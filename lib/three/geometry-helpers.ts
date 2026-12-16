import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Simple deterministic 2D trig-based fBm noise for organic terrain & rock sculpting.
 */
export function fbm2(x: number, z: number): number {
  let v = 0;
  v += Math.sin(x * 0.55 + z * 0.35) * 0.5;
  v += Math.cos(x * 1.15 - z * 0.85) * 0.25;
  v += Math.sin(x * 2.1 + z * 1.9 + 1.3) * 0.14;
  v += Math.cos(x * 3.7 - z * 3.2 + 2.4) * 0.08;
  return v;
}

/**
 * Creates a rounded beveled box for tactile, light-catching storybook craftsmanship.
 */
export function roundedBox(
  w: number,
  h: number,
  d: number,
  radius = 0.03,
  segments = 1, // F-08 default: single subdivision; callers may raise it
): THREE.BufferGeometry {
  const safeR = Math.min(radius, Math.min(w, h, d) * 0.42);
  // F-08: rounding below 4cm is imperceptible at scene scale, and a plain
  // box is 12 tris vs 108-150 for a single-subdivision rounded box — the
  // structural walls/beams/trim budget depends on this fast path.
  if (safeR < 0.04) return new THREE.BoxGeometry(w, h, d);
  return new RoundedBoxGeometry(w, h, d, segments, safeR);
}

/**
 * Builds a single thick, curved, scalloped clay roof shingle with rounded lower lip.
 * Intended for high-density InstancedMesh roofs.
 */
export function createScallopedShingleGeometry(
  width = 0.48,
  length = 0.54,
  thickness = 0.085,
): THREE.BufferGeometry {
  const hw = width / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(hw, length * 0.62);
  // Rounded scalloped bottom edge
  shape.absarc(0, length * 0.62, hw, 0, Math.PI, false);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.02,
    bevelSegments: 1, // F-08: shingles are instanced thousands of times
    curveSegments: 4,
  });
  // Lay flat on XZ with curved tip pointing +Z
  geo.rotateX(Math.PI / 2);
  // Slight gentle arch along X for hand-laid clay look
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const arch = Math.cos((x / hw) * (Math.PI / 2)) * 0.028;
    const cup = (z / length) * 0.025;
    pos.setY(i, y + arch + cup);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a single thick, beveled rectangular clay tile for the Cozy Parlor patchwork roof
 * matching the sage/rose/ochre square tiles in the reference image.
 */
export function createBeveledRectTileGeometry(
  width = 0.52,
  length = 0.5,
  thickness = 0.082,
): THREE.BufferGeometry {
  const hw = width / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(hw, length);
  shape.lineTo(-hw, length);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false, // F-08: instanced ~470x; chamfer is sub-pixel
  });
  geo.rotateX(Math.PI / 2);
  // Subtle organic pillow crown on top face
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const crown =
      Math.cos((x / hw) * (Math.PI / 2)) * 0.014 +
      Math.sin((z / length) * Math.PI) * 0.01;
    pos.setY(i, y + crown);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Evaluates a graceful bell-cast / gently bended storybook roof curve.
 * u = 0 is the ridge peak (0, 0); u = 1 is the flared eave tip (span, -rise).
 * Returns local x (downslope), local y (downward drop), and tangent slope angle (positive magnitude).
 */
export function sampleBellCastRoof(
  u: number,
  span: number,
  rise: number,
  sag = 0.34,
): { x: number; y: number; angle: number } {
  const x = u * span;
  // Steep near ridge, gentle concave curve downslope, flared softer at eaves
  const y = -rise * (u + sag * u * (1 - u));
  const dydu = -rise * (1 + sag * (1 - 2 * u));
  const angle = Math.atan2(-dydu, span);
  return { x, y, angle };
}

/**
 * Builds an extruded curved (bell-cast) roof deck or bargeboard beam running along local Z.
 * Top surface runs from (0, 0) at ridge down to (span, -rise) at eave.
 */
export function createCurvedRoofDeckGeometry(
  span: number,
  rise: number,
  lengthZ: number,
  thickness = 0.22,
  sag = 0.34,
  segments = 12, // F-08: roof decks merge into a few draw calls
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const pt = sampleBellCastRoof(u, span, rise, sag);
    if (i === 0) shape.moveTo(pt.x, pt.y);
    else shape.lineTo(pt.x, pt.y);
  }
  // Underside offset perpendicular-ish (down in Y + slight inward X)
  for (let i = segments; i >= 0; i--) {
    const u = i / segments;
    const pt = sampleBellCastRoof(u, span, rise, sag);
    const nx = -Math.sin(pt.angle);
    const ny = -Math.cos(pt.angle);
    shape.lineTo(pt.x + nx * thickness, pt.y + ny * thickness);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: lengthZ,
    bevelEnabled: true,
    bevelThickness: 0.028,
    bevelSize: 0.022,
    bevelSegments: 1,
    curveSegments: 5, // F-08: roof decks are large but viewed at a distance
  });
  geo.translate(0, 0, -lengthZ / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a high-resolution organically sculpted mossy hillside mound matching the diorama base.
 */
export function createSculptedHillsideGeometry(
  radiusTop = 9.4,
  radiusBottom = 11.4,
  height = 1.65,
  radialSegs = 48,
  heightSegs = 8,
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(
    radiusTop,
    radiusBottom,
    height,
    radialSegs,
    heightSegs,
    false,
  );
  // Scale to diorama oval footprint
  geo.scale(1.14, 1, 0.9);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x / 1.14, z / 0.9);
    const angle = Math.atan2(z, x);

    // Undulating organic edge silhouette
    const edgeWarp =
      1 +
      Math.sin(angle * 3 + 0.4) * 0.055 +
      Math.cos(angle * 5 - 1.1) * 0.04 +
      Math.sin(angle * 9 + 0.8) * 0.02;

    let nx = x * edgeWarp;
    let nz = z * edgeWarp;
    let ny = y;

    const topNorm = (y + height / 2) / height; // 0 = bottom, 1 = top
    if (topNorm > 0.85) {
      // Gentle rolling mossy meadow surface, flatter in the center under the house
      const distFromCenter = Math.hypot(x * 0.9, (z + 0.2) * 1.1);
      const flatMask = THREE.MathUtils.smoothstep(distFromCenter, 3.6, 8.8);
      const bump = fbm2(x * 0.65, z * 0.65) * 0.42 + fbm2(x * 1.8, z * 1.8) * 0.14;
      ny += bump * flatMask;
      // Slightly raised cozy garden banks on left & right sides
      if (Math.abs(x) > 5.0 && z < 3.5) {
        ny += THREE.MathUtils.smoothstep(Math.abs(x), 5.0, 8.0) * 0.36;
      }
      // Subtle downward slope along the very front edge for the cliff outcrop
      if (z > 5.6) {
        ny -= THREE.MathUtils.smoothstep(z, 5.6, 8.8) * 0.34;
      }
    } else if (topNorm > 0.05) {
      // Craggy terraced hillside rim
      const crag =
        fbm2(x * 0.9, z * 0.9 + y * 1.4) * 0.52 +
        Math.sin(angle * 11 + y * 3.0) * 0.18;
      const radialScale = 1 + (crag * 0.075) * (r / Math.max(1, radiusBottom));
      nx *= radialScale;
      nz *= radialScale;
      ny += fbm2(x * 1.3, z * 1.3) * 0.16;
    }

    pos.setXYZ(i, nx, ny, nz);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a displaced natural boulder geometry with faceted yet smooth rock strata.
 */
export function createSculptedRockGeometry(seed = 1, radius = 0.65): THREE.BufferGeometry {
  // F-08: detail 1 (80 tris) instead of 3 (1,280) — the fbm displacement
  // still reads as a sculpted boulder and the scene stays inside the §5.1
  // triangle budget (114 boulders ≈ 9k tris instead of 146k).
  const geo = new THREE.IcosahedronGeometry(radius, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const n1 = Math.sin(vx * 3.2 + seed * 1.7) * Math.cos(vz * 2.9 - seed * 0.8);
    const n2 = Math.sin(vy * 4.5 + vx * 2.1 + seed) * 0.5;
    const strata = Math.sin(vy * 7.0) * 0.08;
    const disp = 1 + n1 * 0.22 + n2 * 0.12 + strata;
    // Slightly flatten rock underside for grounded seating
    const ySquash = vy < 0 ? 0.62 : 0.86;
    pos.setXYZ(i, vx * disp, vy * disp * ySquash, vz * disp);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a smooth curved toadstool mushroom cap with slight ruffled rim and rounded apex.
 */
export function createMushroomCapGeometry(radius = 0.32): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 8;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps; // 0 = apex, 1 = outer lip curled under
    const a = t * Math.PI * 0.62;
    const x = Math.sin(a) * radius * (1 + Math.pow(t, 2.2) * 0.16);
    const y = Math.cos(a) * radius * 0.72 + Math.sin(t * Math.PI) * 0.04;
    pts.push(new THREE.Vector2(Math.max(0.002, x), y));
  }
  // Underside return for real cap thickness
  pts.push(new THREE.Vector2(radius * 0.9, 0.02));
  pts.push(new THREE.Vector2(radius * 0.28, 0.08));
  const geo = new THREE.LatheGeometry(pts, 10);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a sculpted rounded leaf geometry for lush vines, window boxes, and fern clusters.
 */
export function createSculptedLeafGeometry(length = 0.28, width = 0.18): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(width, length * 0.35, 0, length);
  shape.quadraticCurveTo(-width, length * 0.35, 0, 0);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.024,
    bevelEnabled: false,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 0,
    curveSegments: 3, // F-08: fewer rim segments — 240 leaves in the default scene
  });
  geo.rotateX(-Math.PI / 2);
  // Natural downward droop curl
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    const norm = -z / length;
    pos.setY(i, pos.getY(i) - norm * norm * 0.08);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a high-detail 5-petal wildflower bloom geometry (single draw call via InstancedMesh!).
 */
export function createFivePetalFlowerGeometry(radius = 0.12): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const petals = 5;
  // F-08: 10 outline steps and no bevel — 380 blooms + tree blossoms in
  // the default garden, and at this radius the bevel is sub-pixel anyway.
  const steps = 8;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const lobe = 0.48 + 0.52 * Math.pow(Math.abs(Math.sin((a * petals) / 2)), 0.75);
    const r = radius * lobe;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.028,
    bevelEnabled: false,
  });
  geo.rotateX(-Math.PI / 2);
  // Subtle cupped petal rise
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getZ(i));
    pos.setY(i, pos.getY(i) + (r / radius) * 0.032);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a carved stone arch made of real individual wedge voussoir blocks with bevels.
 */
export function createVoussoirArch(
  innerRadius: number,
  thickness: number,
  depth: number,
  blockCount: number,
  stoneColors: string[],
): THREE.Group {
  const g = new THREE.Group();
  const step = Math.PI / blockCount;
  const arcLen = innerRadius * step * 0.92;

  for (let i = 0; i < blockCount; i++) {
    const ang = (i + 0.5) * step;
    const isKeystone = i === Math.floor(blockCount / 2);
    const bThick = isKeystone ? thickness * 1.24 : thickness * (0.94 + (i % 2) * 0.08);
    const bGeo = roundedBox(arcLen * 1.08, bThick, depth + (isKeystone ? 0.05 : 0), 0.025, 1);
    const bMat = new THREE.MeshStandardMaterial({
      color: stoneColors[i % stoneColors.length],
      roughness: 0.91,
      metalness: 0.02,
    });
    const m = new THREE.Mesh(bGeo, bMat);
    const rMid = innerRadius + bThick * 0.45;
    m.position.set(Math.cos(ang) * rMid, Math.sin(ang) * rMid, 0);
    m.rotation.z = ang - Math.PI / 2;
    g.add(m);
  }
  return g;
}

/**
 * Creates a turned LatheGeometry baluster for staircases and upper balcony rails.
 */
export function createBalusterGeometry(height = 0.88): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.068, 0.0),
    new THREE.Vector2(0.068, height * 0.14),
    new THREE.Vector2(0.042, height * 0.22),
    new THREE.Vector2(0.064, height * 0.36),
    new THREE.Vector2(0.036, height * 0.54),
    new THREE.Vector2(0.058, height * 0.72),
    new THREE.Vector2(0.038, height * 0.84),
    new THREE.Vector2(0.064, height * 0.92),
    new THREE.Vector2(0.064, height),
    new THREE.Vector2(0.0, height),
  ];
  return new THREE.LatheGeometry(pts, 10);
}

/**
 * Creates a delicate climbing ivy vine (curved TubeGeometry stem + instanced sculpted leaves).
 */
export function createIvyVine(
  points: THREE.Vector3[],
  leafCount: number,
  seed: number,
  leafGeo: THREE.BufferGeometry,
  stemMat: THREE.Material,
  leafPalette: string[],
): THREE.Group {
  const rand = seededRand(seed);
  const g = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3(points);
  const stem = new THREE.Mesh(
    new THREE.TubeGeometry(curve, Math.max(20, points.length * 8), 0.032, 8, false),
    stemMat,
  );
  g.add(stem);

  const leafMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.78,
    metalness: 0.02,
    // F-08: extruded leaves are closed volumes — FrontSide halves the
    // rasterized fragments (overdraw) with no visible change.
    side: THREE.FrontSide,
  });
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, leafCount);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const p = new THREE.Vector3();
  const t = new THREE.Vector3();

  for (let i = 0; i < leafCount; i++) {
    const u = Math.min(0.98, Math.max(0.02, i / leafCount + (rand() - 0.5) * 0.06));
    curve.getPoint(u, p);
    curve.getTangent(u, t);
    const side = i % 2 === 0 ? 1 : -1;
    dummy.position.set(
      p.x + (rand() - 0.5) * 0.14 + side * 0.06,
      p.y + (rand() - 0.5) * 0.12,
      p.z + 0.04 + rand() * 0.08,
    );
    dummy.rotation.set(
      0.5 + rand() * 0.9,
      side * (0.4 + rand() * 1.1),
      (rand() - 0.5) * 0.7,
    );
    dummy.scale.setScalar(0.58 + rand() * 0.62);
    dummy.updateMatrix();
    leaves.setMatrixAt(i, dummy.matrix);
    col.set(leafPalette[Math.floor(rand() * leafPalette.length)]);
    leaves.setColorAt(i, col);
  }
  leaves.instanceMatrix.needsUpdate = true;
  if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
  leaves.computeBoundingSphere();
  leaves.castShadow = true;
  leaves.receiveShadow = true;
  g.add(leaves);
  return g;
}

import * as THREE from 'three';
import { ManorRoom, ManorState, RoomItem } from '../types';
import { buildFurnitureItem } from './furniture';
import { mergeMobileStaticByMaterial, mergeStaticByMaterial } from './batching';
import { applyMobileGeometryLod, trimToTriangleBudget } from './mobile-lod';
import {
  createBalusterGeometry,
  createBeveledRectTileGeometry,
  createCurvedRoofDeckGeometry,
  createFivePetalFlowerGeometry,
  createIvyVine,
  createMushroomCapGeometry,
  createScallopedShingleGeometry,
  createSculptedHillsideGeometry,
  createSculptedLeafGeometry,
  createSculptedRockGeometry,
  createVoussoirArch,
  fbm2,
  roundedBox,
  sampleBellCastRoof,
  seededRand,
} from './geometry-helpers';
import { getManorTheme } from '../themes';
import { getFloorTexture, ManorTextureSet } from './textures';

export type ManorRenderTier = 'desktop' | 'mobile';
export type ManorPointLightBudget = 0 | 2 | 4;

export interface ManorSceneHandles {
  root: THREE.Group;
  floor1Group: THREE.Group;
  floor2Group: THREE.Group;
  floor3Group: THREE.Group;
  roofGroup: THREE.Group;
  roomHitTargets: THREE.Mesh[];
  itemGroups: Map<string, THREE.Group>;
  roomGlowLights: Map<string, THREE.PointLight>;
  windowMaterials: THREE.MeshStandardMaterial[];
  smokePuffs: Array<{ mesh: THREE.Mesh; offset: number; speed: number; basePos: THREE.Vector3 }>;
  selectionRing: THREE.Mesh;
  activeRoomRing: THREE.Mesh;
  updateAtmosphere: (elapsed: number) => void;
  dispose: () => void;
}

function matStd(
  color: string | number,
  opts: {
    roughness?: number;
    metalness?: number;
    bumpMap?: THREE.Texture;
    bumpScale?: number;
    map?: THREE.Texture;
    emissive?: string | number;
    emissiveIntensity?: number;
    side?: THREE.Side;
    transparent?: boolean;
    opacity?: number;
  } = {},
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    // F-08: quantized params — variants batch into one draw call.
    roughness: 0.8,
    metalness: 0.03,
    bumpMap: opts.bumpMap,
    bumpScale: opts.bumpScale ?? 0.04,
    map: opts.map,
    emissive: opts.emissive !== undefined ? new THREE.Color(opts.emissive) : undefined,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    side: opts.side ?? THREE.FrontSide,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
  });
}

function markShadows(obj: THREE.Object3D, cast = true, receive = true) {
  obj.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) {
      c.castShadow = cast;
      c.receiveShadow = receive;
    }
  });
}

/**
 * Computes approximate terrain height of the main mossy hillside diorama mound.
 */
function sampleHillHeight(x: number, z: number): number {
  const distFromCenter = Math.hypot(x * 0.9, (z + 0.2) * 1.1);
  const flatMask = THREE.MathUtils.smoothstep(distFromCenter, 3.6, 8.8);
  let y = 0.02 + (fbm2(x * 0.65, z * 0.65) * 0.42 + fbm2(x * 1.8, z * 1.8) * 0.14) * flatMask;
  if (Math.abs(x) > 5.0 && z < 3.5) {
    y += THREE.MathUtils.smoothstep(Math.abs(x), 5.0, 8.0) * 0.36;
  }
  if (z > 5.6) {
    y -= THREE.MathUtils.smoothstep(z, 5.6, 8.8) * 0.34;
  }
  return y;
}

/**
 * Subtle color variation helper for hand-laid clay shingles and stones.
 */
function jitterColor(hex: string, rand: () => number, amount = 0.06): THREE.Color {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(
    (hsl.h + (rand() - 0.5) * amount * 0.35 + 1) % 1,
    THREE.MathUtils.clamp(hsl.s + (rand() - 0.5) * amount * 0.8, 0.05, 0.92),
    THREE.MathUtils.clamp(hsl.l + (rand() - 0.5) * amount * 1.5, 0.14, 0.9),
  );
  return c;
}

/**
 * Builds a gently bended bell-cast pitched roof slope anchored at local ridge (0, 0, z)
 * sweeping smoothly down to (spanX, -riseY, z). Left slopes simply rotate Y = Math.PI
 * so both halves meet EXACTLY flush along the ridge line with zero crossover or gap.
 */
function buildBellCastRoofSlopeBase(
  opts: {
    spanX: number; // horizontal run from ridge (0) to eave tip (spanX)
    riseY: number; // vertical drop from ridge (0) to eave tip (-riseY)
    lengthZ: number; // span along the ridge
    sag?: number; // concave bell-cast curvature (0.28–0.40 gives cozy storybook curve)
    baseColor: string;
    accentColor?: string;
    patchMode?: 'none' | 'left_sage' | 'striped' | 'parlor_patchwork';
    tileGeo: THREE.BufferGeometry;
    edgeScallopGeo?: THREE.BufferGeometry;
    underlayMat: THREE.Material;
    bargeMat?: THREE.Material;
    seed: number;
    shingleWidth?: number;
    rowStep?: number;
    withFrontBarge?: boolean;
    withBackBarge?: boolean;
    starterCourseColor?: string;
    detailScale?: number;
  },
): THREE.Group {
  const rand = seededRand(opts.seed);
  const g = new THREE.Group();
  const sag = opts.sag ?? 0.34;

  // Solid extruded curved deck so zero sky leaks between tiles
  const deckGeo = createCurvedRoofDeckGeometry(
    opts.spanX + 0.06,
    opts.riseY + 0.04,
    opts.lengthZ,
    0.22,
    sag,
    Math.max(8, Math.round(20 / (opts.detailScale ?? 1))),
  );
  const deck = new THREE.Mesh(deckGeo, opts.underlayMat);
  deck.position.y = -0.02;
  g.add(deck);

  // Curved exposed timber bargeboards matching the exact bell-cast profile
  if (opts.bargeMat && (opts.withFrontBarge || opts.withBackBarge)) {
    const bargeGeo = createCurvedRoofDeckGeometry(
      opts.spanX + 0.14,
      opts.riseY + 0.09,
      0.24,
      0.28,
      sag,
      Math.max(8, Math.round(20 / (opts.detailScale ?? 1))),
    );
    if (opts.withFrontBarge) {
      const fb = new THREE.Mesh(bargeGeo, opts.bargeMat);
      fb.position.set(0, -0.04, opts.lengthZ / 2 - 0.06);
      g.add(fb);
    }
    if (opts.withBackBarge) {
      const bb = new THREE.Mesh(bargeGeo, opts.bargeMat);
      bb.position.set(0, -0.04, -opts.lengthZ / 2 + 0.06);
      g.add(bb);
    }
  }

  // Approximate arc length down the curved roof slope
  let arcLen = 0;
  let prev = sampleBellCastRoof(0, opts.spanX, opts.riseY, sag);
  for (let i = 1; i <= 16; i++) {
    const curr = sampleBellCastRoof(i / 16, opts.spanX, opts.riseY, sag);
    arcLen += Math.hypot(curr.x - prev.x, curr.y - prev.y);
    prev = curr;
  }

  const densityScale = opts.detailScale ?? 1;
  const sW = (opts.shingleWidth ?? 0.54) * densityScale;
  const rowStep = (opts.rowStep ?? 0.44) * densityScale;
  const rows = Math.max(2, Math.floor((arcLen - 0.06) / rowStep));
  const cols = Math.max(2, Math.floor((opts.lengthZ - 0.04) / (sW * 0.94)));
  const total = rows * cols;

  const shingleMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.72,
    metalness: 0.04,
  });
  const inst = new THREE.InstancedMesh(opts.tileGeo, shingleMat, total);
  const dummy = new THREE.Object3D();
  const warmOchre = '#c9a374';

  let idx = 0;
  for (let r = 0; r < rows; r++) {
    // r = 0 at eaves (u ~ 0.96), r = rows-1 near ridge (u ~ 0.04) so upper courses overlap lower
    const u = THREE.MathUtils.clamp(1 - (r + 0.48) / rows, 0.03, 0.97);
    const pt = sampleBellCastRoof(u, opts.spanX, opts.riseY, sag);
    const nx = Math.sin(pt.angle);
    const ny = Math.cos(pt.angle);
    const stagger = opts.patchMode === 'parlor_patchwork' ? 0 : (r % 2) * (sW * 0.44);

    for (let c = 0; c < cols; c++) {
      if (idx >= total) break;
      const rz =
        -opts.lengthZ / 2 +
        (c + 0.5) * (opts.lengthZ / cols) +
        (stagger > 0 ? stagger - sW * 0.22 : 0);
      const clampedZ = THREE.MathUtils.clamp(
        rz,
        -opts.lengthZ / 2 + 0.2,
        opts.lengthZ / 2 - 0.2,
      );

      // Slight lip lift per row so overlapping edge reads crisply in sunlight
      const lift = 0.055 + (r % 2) * 0.008 + (r / rows) * 0.025 + (rand() - 0.5) * 0.01;
      dummy.position.set(
        pt.x + nx * lift,
        pt.y + ny * lift,
        clampedZ + (rand() - 0.5) * 0.016,
      );
      // ZYX order: rotate Y by +PI/2 (local +Z tip -> +X), then Z by -pt.angle (aim down curved slope!)
      dummy.rotation.order = 'ZYX';
      dummy.rotation.set(
        (rand() - 0.5) * 0.03,
        Math.PI / 2 + (rand() - 0.5) * 0.03,
        -pt.angle + 0.065 + (rand() - 0.5) * 0.025,
      );
      dummy.scale.set(
        0.96 + rand() * 0.08,
        1 + rand() * 0.14,
        0.96 + rand() * 0.12,
      );
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);

      let hex = opts.baseColor;
      if (r === 0 && opts.starterCourseColor) {
        hex = opts.starterCourseColor;
      } else if (opts.accentColor) {
        if (opts.patchMode === 'left_sage') {
          if (clampedZ > 0.2 && r >= 1 && r <= rows - 2 && rand() > 0.15) hex = opts.accentColor;
          else if (clampedZ > -0.35 && rand() > 0.72) hex = opts.accentColor;
        } else if (opts.patchMode === 'parlor_patchwork') {
          // Square clay patchwork matching Image 3: mostly sage green, accented with dusty rose & warm ochre
          const roll = rand();
          if (roll > 0.34) hex = opts.accentColor;
          else if (roll > 0.16) hex = warmOchre;
          else hex = opts.baseColor;
        } else if (opts.patchMode === 'striped') {
          if (r % 2 === 0 && rand() > 0.22) hex = opts.accentColor;
        }
      }
      inst.setColorAt(idx, jitterColor(hex, rand, 0.065));
      idx++;
    }
  }
  inst.count = idx;
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.computeBoundingSphere();
  inst.castShadow = true;
  inst.receiveShadow = true;
  g.add(inst);

  // Dusty-rose 2-column rectangular/scalloped front gable edging strip matching Cozy Parlor reference!
  if (opts.patchMode === 'parlor_patchwork' && opts.edgeScallopGeo) {
    const rakeRows = rows + 1;
    const edgeCount = rakeRows * 2;
    const edgeMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.7,
      metalness: 0.04,
    });
    // F-12: the guard requires edgeScallopGeo — instancing tileGeo here
    // ignored the dedicated scallop geometry entirely.
    const edgeInst = new THREE.InstancedMesh(
      opts.edgeScallopGeo,
      edgeMat,
      edgeCount,
    );
    let ei = 0;
    for (let i = 0; i < rakeRows; i++) {
      const u = THREE.MathUtils.clamp(1 - (i + 0.35) / rakeRows, 0.03, 0.98);
      const pt = sampleBellCastRoof(u, opts.spanX, opts.riseY, sag);
      const nx = Math.sin(pt.angle);
      const ny = Math.cos(pt.angle);
      for (let col = 0; col < 2; col++) {
        dummy.position.set(
          pt.x + nx * (0.09 + col * 0.008),
          pt.y + ny * (0.09 + col * 0.008),
          opts.lengthZ / 2 - 0.14 - col * 0.44,
        );
        dummy.rotation.order = 'ZYX';
        dummy.rotation.set(0, Math.PI / 2, -pt.angle + 0.07);
        dummy.scale.set(0.92, 1.15, 1.04);
        dummy.updateMatrix();
        edgeInst.setMatrixAt(ei, dummy.matrix);
        edgeInst.setColorAt(ei, jitterColor(opts.baseColor, rand, 0.045));
        ei++;
      }
    }
    edgeInst.count = ei;
    edgeInst.instanceMatrix.needsUpdate = true;
    if (edgeInst.instanceColor) edgeInst.instanceColor.needsUpdate = true;
    edgeInst.computeBoundingSphere();
    edgeInst.castShadow = true;
    edgeInst.receiveShadow = true;
    g.add(edgeInst);
  }

  return g;
}

/**
 * Builds a plump bell-cast conical/dome shingled turret roof with concentric overlapping
 * 3D scalloped shingles (optional rose/sage split patch & optional brass finial).
 */
function buildConicalShingledRoof(
  radius: number,
  height: number,
  baseColor: string,
  accentColor: string,
  shingleGeo: THREE.BufferGeometry,
  underlayMat: THREE.Material,
  seed: number,
  rings = 5,
  opts: {
    withFinial?: boolean;
    splitRoseSage?: boolean;
    bellCastSag?: number;
  } = {},
): THREE.Group {
  const rand = seededRand(seed);
  const g = new THREE.Group();
  const withFinial = opts.withFinial ?? true;
  const bellSag = opts.bellCastSag ?? 0.24;

  // Bell-cast curved Lathe cone core so silhouette flares softly at eaves
  const conePts: THREE.Vector2[] = [];
  const segs = 16;
  for (let i = 0; i <= segs; i++) {
    const u = i / segs; // 0 = apex, 1 = bottom rim
    const pt = sampleBellCastRoof(u, radius * 0.96, height * 0.96, bellSag);
    conePts.push(new THREE.Vector2(Math.max(0.01, pt.x), height * 0.96 + pt.y));
  }
  conePts.push(new THREE.Vector2(0.01, 0));
  const core = new THREE.Mesh(
    new THREE.LatheGeometry(conePts, 32),
    underlayMat,
  );
  g.add(core);

  // Molded wooden eaves trim ring
  const eaveRing = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 0.95, 0.072, 12, 36),
    matStd('#8b6548', { roughness: 0.8 }),
  );
  eaveRing.rotation.x = Math.PI / 2;
  eaveRing.position.y = 0.04;
  g.add(eaveRing);

  const transforms: Array<{ mat: THREE.Matrix4; color: THREE.Color }> = [];
  const dummy = new THREE.Object3D();

  for (let r = 0; r < rings; r++) {
    const u = THREE.MathUtils.lerp(0.92, 0.14, r / rings); // bottom rim -> near apex
    const pt = sampleBellCastRoof(u, radius * 0.98, height * 0.98, bellSag);
    const ringR = pt.x;
    const ringY = height * 0.98 + pt.y + 0.03;
    const count = Math.max(8, Math.round((ringR * Math.PI * 2) / 0.39));
    const offsetA = (r % 2) * (Math.PI / count);

    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + offsetA;
      dummy.position.set(
        Math.sin(a) * (ringR + 0.025),
        ringY,
        Math.cos(a) * (ringR + 0.025),
      );
      dummy.rotation.order = 'YXZ';
      dummy.rotation.set(
        Math.PI / 2 - pt.angle - 0.1 + (rand() - 0.5) * 0.04,
        a,
        (rand() - 0.5) * 0.04,
      );
      const s = THREE.MathUtils.lerp(0.98, 0.62, r / rings) * (0.94 + rand() * 0.1);
      dummy.scale.set(s * 0.95, 0.96, s);
      dummy.updateMatrix();

      let useAccent = false;
      if (opts.splitRoseSage) {
        // Cozy Parlor reference split dome: dusty-rose front-left wedge & sage-green front-right wedge
        const normA = Math.atan2(Math.sin(a), Math.cos(a)); // -PI .. +PI, 0 is front (+Z)
        if (normA >= 0.08 && normA <= 1.65) useAccent = true;
        else if (normA > 1.65 && normA < 2.25) useAccent = rand() > 0.65;
        else if (r >= rings - 1 && Math.abs(normA) < 0.65) useAccent = false;
        else useAccent = normA < -1.8 && r % 2 === 0;
      } else {
        useAccent = r >= 2 ? rand() > 0.22 : r === 1 ? i % 3 === 0 : false;
      }
      transforms.push({
        mat: dummy.matrix.clone(),
        color: jitterColor(useAccent ? accentColor : baseColor, rand, 0.065),
      });
    }
  }

  const sMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.72,
    metalness: 0.04,
  });
  const inst = new THREE.InstancedMesh(shingleGeo, sMat, transforms.length);
  transforms.forEach((tr, i) => {
    inst.setMatrixAt(i, tr.mat);
    inst.setColorAt(i, tr.color);
  });
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.computeBoundingSphere();
  inst.castShadow = true;
  inst.receiveShadow = true;
  g.add(inst);

  if (withFinial) {
    const finialPts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.18, 0),
      new THREE.Vector2(0.12, 0.08),
      new THREE.Vector2(0.05, 0.16),
      new THREE.Vector2(0.12, 0.26),
      new THREE.Vector2(0.04, 0.36),
      new THREE.Vector2(0.008, 0.52),
    ];
    const finial = new THREE.Mesh(
      new THREE.LatheGeometry(finialPts, 18),
      new THREE.MeshPhysicalMaterial({
        color: '#cfa858',
        roughness: 0.24,
        metalness: 0.86,
        clearcoat: 0.4,
      }),
    );
    finial.position.y = height * 0.9;
    g.add(finial);
  }

  return g;
}

/**
 * Helper to create an arched shuttered window with carved sill corbels, muntin mullions,
 * louvered shutters with individual slats, and overflowing sculpted flower box.
 */
function buildArchedWindow(
  width: number,
  height: number,
  shutterColor: string,
  trimColor: string,
  windowTex: THREE.Texture,
  windowMats: THREE.MeshStandardMaterial[],
  leafGeo: THREE.BufferGeometry,
  flowerGeo: THREE.BufferGeometry,
  withShutters = true,
  withFlowerBox = true,
): THREE.Group {
  const g = new THREE.Group();
  const frameMat = matStd(trimColor, { roughness: 0.76 });
  const muntinMat = matStd('#6c4b32', { roughness: 0.78 });
  const winMat = matStd('#ffe6aa', {
    map: windowTex,
    roughness: 0.18,
    metalness: 0.06,
    emissive: '#ffbf59',
    emissiveIntensity: 0.95,
  });
  windowMats.push(winMat);

  // Glowing recessed glass (rectangular body + semi-circular arch top)
  const pane = new THREE.Mesh(roundedBox(width, height * 0.72, 0.06, 0.01, 1), winMat);
  pane.position.y = height * 0.36;
  g.add(pane);

  const arch = new THREE.Mesh(
    new THREE.CylinderGeometry(width / 2, width / 2, 0.06, 22, 1, false, 0, Math.PI),
    winMat,
  );
  arch.rotation.z = Math.PI / 2;
  arch.rotation.y = Math.PI / 2;
  arch.position.y = height * 0.72;
  g.add(arch);

  // Raised 3D window muntin bars (crossbars inside glass)
  const vBar = new THREE.Mesh(roundedBox(0.036, height * 0.95, 0.095, 0.008, 1), muntinMat);
  vBar.position.set(0, height * 0.48, 0.02);
  g.add(vBar);
  for (const hy of [0.28, 0.56]) {
    const hBar = new THREE.Mesh(roundedBox(width, 0.034, 0.095, 0.008, 1), muntinMat);
    hBar.position.set(0, height * hy, 0.02);
    g.add(hBar);
  }

  // Carved stone/timber surround posts & arch trim
  for (const sx of [-width / 2 - 0.065, width / 2 + 0.065]) {
    const post = new THREE.Mesh(roundedBox(0.12, height * 0.8, 0.18, 0.022, 1), frameMat);
    post.position.set(sx, height * 0.39, 0.04);
    g.add(post);
  }
  const archRim = new THREE.Mesh(
    new THREE.TorusGeometry(width / 2 + 0.06, 0.072, 12, 24, Math.PI),
    frameMat,
  );
  archRim.position.set(0, height * 0.72, 0.05);
  g.add(archRim);

  // Keystone block on top of arched window
  const keystone = new THREE.Mesh(roundedBox(0.14, 0.19, 0.2, 0.02, 1), frameMat);
  keystone.position.set(0, height * 0.72 + width / 2 + 0.08, 0.07);
  g.add(keystone);

  // Molded sill & twin carved corbel brackets underneath
  const sill = new THREE.Mesh(roundedBox(width + 0.38, 0.13, 0.32, 0.025, 1), frameMat);
  sill.position.set(0, -0.03, 0.1);
  g.add(sill);
  for (const cx of [-width * 0.38, width * 0.38]) {
    const corbel = new THREE.Mesh(roundedBox(0.11, 0.18, 0.2, 0.025, 1), frameMat);
    corbel.position.set(cx, -0.15, 0.09);
    g.add(corbel);
  }

  // Louvered wooden shutters with individual angled slats
  if (withShutters) {
    const shutterMat = matStd(shutterColor, { roughness: 0.78 });
    const shDark = matStd('#4e6442', { roughness: 0.82 });
    const shW = width * 0.44;
    const shH = height * 0.76;
    for (const side of [-1, 1]) {
      const shGroup = new THREE.Group();
      shGroup.position.set(side * (width / 2 + 0.3), height * 0.4, 0.12);
      shGroup.rotation.y = -side * 0.2;

      const panel = new THREE.Mesh(roundedBox(shW, shH, 0.065, 0.014, 1), shutterMat);
      shGroup.add(panel);
      // Border stiles
      for (const bx of [-shW * 0.4, shW * 0.4]) {
        const stile = new THREE.Mesh(roundedBox(0.048, shH * 0.96, 0.08, 0.01, 1), shutterMat);
        stile.position.x = bx;
        shGroup.add(stile);
      }
      // 7 angled louver slats
      const slatCount = 7;
      for (let s = 0; s < slatCount; s++) {
        const sy = -shH * 0.36 + (s / (slatCount - 1)) * (shH * 0.72);
        const slat = new THREE.Mesh(roundedBox(shW * 0.74, 0.028, 0.09, 0.005, 1), shDark);
        slat.position.set(0, sy, 0.01);
        slat.rotation.x = 0.35;
        shGroup.add(slat);
      }
      g.add(shGroup);
    }
  }

  // Overflowing sculpted flower box with drooping leaves + 5-petal blooms
  if (withFlowerBox) {
    const boxMat = matStd('#a66e4e', { roughness: 0.86 });
    const box = new THREE.Mesh(roundedBox(width + 0.22, 0.21, 0.26, 0.025, 1), boxMat);
    box.position.set(0, -0.14, 0.22);
    g.add(box);
    const rim = new THREE.Mesh(roundedBox(width + 0.28, 0.055, 0.3, 0.015, 1), boxMat);
    rim.position.set(0, -0.02, 0.22);
    g.add(rim);

    const leafPalette = ['#617d48', '#739155', '#55703f', '#87a364'];
    for (let i = 0; i < 12; i++) {
      const t = (i / 11 - 0.5) * (width * 0.95);
      const lf = new THREE.Mesh(
        leafGeo,
        matStd(leafPalette[i % leafPalette.length], { roughness: 0.82, side: THREE.DoubleSide }),
      );
      lf.position.set(t, 0.0 + (i % 2) * 0.04, 0.24 + (i % 3) * 0.02);
      lf.rotation.set(0.75 + (i % 3) * 0.2, (i - 5.5) * 0.28, (i % 2 === 0 ? 1 : -1) * 0.22);
      lf.scale.setScalar(0.72 + (i % 3) * 0.14);
      g.add(lf);
    }

    const flowerCols = ['#e6adc0', '#f4dc7d', '#c5a3d8', '#f5eee0'];
    for (let i = 0; i < 7; i++) {
      const t = (i / 6 - 0.5) * (width * 0.88);
      const fl = new THREE.Mesh(
        flowerGeo,
        matStd(flowerCols[i % flowerCols.length], { roughness: 0.65 }),
      );
      fl.position.set(t, 0.09 + (i % 2) * 0.05, 0.29 + (i % 2) * 0.04);
      fl.rotation.set(0.55 + (i % 3) * 0.12, i * 0.9, 0);
      fl.scale.setScalar(0.85 + (i % 2) * 0.22);
      g.add(fl);
    }
  }

  return g;
}

/**
 * Builds a ornate terracotta flower pot with sculpted leaf rosette and 5-petal blossoms.
 */
function buildTerracottaPot(
  scale: number,
  leafGeo: THREE.BufferGeometry,
  flowerGeo: THREE.BufferGeometry,
  seed: number,
): THREE.Group {
  const rand = seededRand(seed);
  const g = new THREE.Group();
  const potPts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.16, 0),
    new THREE.Vector2(0.22, 0.26),
    new THREE.Vector2(0.26, 0.3),
    new THREE.Vector2(0.26, 0.37),
    new THREE.Vector2(0.2, 0.37),
    new THREE.Vector2(0.19, 0.32),
    new THREE.Vector2(0, 0.32),
  ];
  const pot = new THREE.Mesh(
    new THREE.LatheGeometry(potPts, 24),
    matStd('#ba7a58', { roughness: 0.86 }),
  );
  g.add(pot);

  const leafColors = ['#6b884f', '#7f9b5c', '#5a7642', '#90aa6b'];
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + rand() * 0.25;
    const lf = new THREE.Mesh(
      leafGeo,
      matStd(leafColors[i % leafColors.length], { roughness: 0.8, side: THREE.DoubleSide }),
    );
    lf.position.set(Math.cos(a) * 0.08, 0.34 + (i % 2) * 0.05, Math.sin(a) * 0.08);
    lf.rotation.set(0.5 + rand() * 0.45, -a + Math.PI / 2, (rand() - 0.5) * 0.25);
    lf.scale.setScalar(0.88 + rand() * 0.38);
    g.add(lf);
  }
  const fCols = ['#e8adc0', '#f6e07f', '#c7a7de', '#f6f0e2'];
  for (let i = 0; i < 4; i++) {
    const a = i * 1.57 + rand() * 0.4;
    const fl = new THREE.Mesh(flowerGeo, matStd(fCols[Math.floor(rand() * fCols.length)], { roughness: 0.68 }));
    fl.position.set(Math.cos(a) * 0.14, 0.5 + rand() * 0.1, Math.sin(a) * 0.14);
    fl.rotation.set(0.35, a, 0.2);
    fl.scale.setScalar(0.82 + rand() * 0.25);
    g.add(fl);
  }

  g.scale.setScalar(scale);
  return g;
}

/**
 * Helper to create a multi-branch gnarled storybook oak tree with smooth instanced foliage
 * and sculpted 5-petal blossoms matching the hero tree in manor-storybook.png.
 */
function buildStorybookTree(
  scale: number,
  seed: number,
  hasBlossoms: boolean,
  flowerGeo: THREE.BufferGeometry,
  mobileTier = false,
): THREE.Group {
  const rand = seededRand(seed);
  const g = new THREE.Group();
  const barkMat = matStd('#6c4e37', { roughness: 0.94 });

  // Twisting high-segment main trunk
  const trunkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.15, 0),
    new THREE.Vector3(0.14, 0.72, 0.08),
    new THREE.Vector3(-0.18, 1.65, -0.06),
    new THREE.Vector3(0.06, 2.55, 0.05),
    new THREE.Vector3(0.16, 3.2, 0.12),
  ]);
  const trunk = new THREE.Mesh(
    new THREE.TubeGeometry(trunkCurve, 16, 0.36, 8, false),
    barkMat,
  );
  g.add(trunk);

  // Subtle tapered upper bark collar
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.62, 0.6, 18), barkMat);
  collar.position.y = 0.2;
  g.add(collar);

  // 5 gnarled flared surface roots
  for (let i = 0; i < 5; i++) {
    const ang = (i * Math.PI * 2) / 5 + 0.3;
    const rc = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(ang) * 0.18, 0.68, Math.sin(ang) * 0.18),
      new THREE.Vector3(Math.cos(ang) * 0.56, 0.24, Math.sin(ang) * 0.56),
      new THREE.Vector3(Math.cos(ang) * 1.02, -0.14, Math.sin(ang) * 1.02),
    ]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(rc, 14, 0.14, 10, false), barkMat));
  }

  // Sweeping boughs and secondary twigs
  const branchTips = hasBlossoms
    ? [
        new THREE.Vector3(-1.2, 3.7, 0.45),
        new THREE.Vector3(1.25, 3.35, -0.2),
        new THREE.Vector3(0.15, 4.35, 0.15),
        new THREE.Vector3(-0.65, 4.15, -0.65),
        new THREE.Vector3(0.95, 3.95, 0.72),
        new THREE.Vector3(0.45, 3.6, -0.95),
      ]
    : [
        new THREE.Vector3(-0.78, 3.25, 0.28),
        new THREE.Vector3(0.88, 3.05, -0.18),
        new THREE.Vector3(0.1, 3.78, 0.12),
        new THREE.Vector3(-0.35, 3.55, -0.45),
      ];

  for (let i = 0; i < branchTips.length; i++) {
    const tip = branchTips[i];
    const startY = 2.15 + (i % 3) * 0.32;
    const bc = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, startY, 0),
      new THREE.Vector3(tip.x * 0.52, startY + 0.58, tip.z * 0.52),
      tip,
    ]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(bc, 16, 0.135 - (i % 2) * 0.025, 10, false), barkMat));
  }

  // High-smoothness instanced leaf cluster puffs
  const desktopPuffCount = hasBlossoms ? 175 : 88;
  const mobilePuffCount = hasBlossoms ? 72 : 40;
  const puffCount = mobileTier ? mobilePuffCount : desktopPuffCount;
  const puffGeo = new THREE.SphereGeometry(0.42, 6, 4);
  const puffMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.86, metalness: 0.0 });
  const puffs = new THREE.InstancedMesh(puffGeo, puffMat, puffCount);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const foliagePalette = ['#7d9153', '#92a562', '#6b7e47', '#a6b571', '#75894d', '#b0bc7d'];

  for (let i = 0; i < puffCount; i++) {
    const center = branchTips[i % branchTips.length];
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    const rad = (0.28 + rand() * 0.92) * (hasBlossoms ? 1.05 : 0.78);
    const py = center.y + Math.abs(Math.cos(phi)) * rad * 0.72 + (rand() - 0.32) * 0.32;
    dummy.position.set(
      center.x + Math.sin(phi) * Math.cos(theta) * rad,
      py,
      center.z + Math.sin(phi) * Math.sin(theta) * rad,
    );
    const s = 0.56 + rand() * 0.58;
    dummy.scale.set(s * (0.9 + rand() * 0.2), s * 0.84, s * (0.9 + rand() * 0.2));
    dummy.rotation.set(rand() * 2, rand() * 2, rand() * 2);
    dummy.updateMatrix();
    puffs.setMatrixAt(i, dummy.matrix);
    // Sunlit crown tip brightening
    const baseHex = foliagePalette[Math.floor(rand() * foliagePalette.length)];
    col.set(baseHex);
    if (py > 4.2) col.offsetHSL(0.01, 0.04, 0.07);
    else if (py < 3.4) col.offsetHSL(-0.01, 0.02, -0.06);
    puffs.setColorAt(i, col);
  }
  puffs.instanceMatrix.needsUpdate = true;
  if (puffs.instanceColor) puffs.instanceColor.needsUpdate = true;
  puffs.computeBoundingSphere();
  puffs.castShadow = true;
  puffs.receiveShadow = true;
  g.add(puffs);

  // Sculpted 5-petal cream/ivory blossoms across the right hero oak crown
  if (hasBlossoms) {
    const blossomCount = mobileTier ? 28 : 82;
    const bMat = matStd('#f8f1df', { roughness: 0.65 });
    const blossoms = new THREE.InstancedMesh(flowerGeo, bMat, blossomCount);
    const bCols = ['#f8f1df', '#f5e4b0', '#f6dce4', '#ffffff'];
    for (let i = 0; i < blossomCount; i++) {
      const center = branchTips[i % branchTips.length];
      const ang = rand() * Math.PI * 2;
      const r = 0.55 + rand() * 0.72;
      dummy.position.set(
        center.x + Math.cos(ang) * r,
        center.y + 0.05 + rand() * 0.92,
        center.z + Math.sin(ang) * r,
      );
      dummy.rotation.set(
        (rand() - 0.5) * 1.1 + 0.5,
        ang,
        (rand() - 0.5) * 0.9,
      );
      dummy.scale.setScalar(0.9 + rand() * 0.65);
      dummy.updateMatrix();
      blossoms.setMatrixAt(i, dummy.matrix);
      col.set(bCols[Math.floor(rand() * bCols.length)]);
      blossoms.setColorAt(i, col);
    }
    blossoms.instanceMatrix.needsUpdate = true;
    if (blossoms.instanceColor) blossoms.instanceColor.needsUpdate = true;
    blossoms.computeBoundingSphere();
    g.add(blossoms);
  }

  g.scale.setScalar(scale);
  markShadows(g, true, true);
  return g;
}

/**
 * Builds the entire explorable 2–3 floor Storybook Manor diorama with rich sculpted geometry.
 */
export function buildStorybookManor(
  state: ManorState,
  textures: ManorTextureSet,
  options: { tier?: ManorRenderTier; pointLightBudget?: ManorPointLightBudget } = {},
): ManorSceneHandles {
  const isMobileTier = options.tier === 'mobile';
  const pointLightBudget = options.pointLightBudget ?? (isMobileTier ? 2 : 4);
  const buildBellCastRoofSlope = (opts: Parameters<typeof buildBellCastRoofSlopeBase>[0]) =>
    buildBellCastRoofSlopeBase({ ...opts, detailScale: isMobileTier ? 1.6 : 1 });
  const rand = seededRand(202612);
  const root = new THREE.Group();
  root.name = 'storybook-manor-root';

  const floor1Group = new THREE.Group();
  floor1Group.name = 'manor-floor-1';
  const floor2Group = new THREE.Group();
  floor2Group.name = 'manor-floor-2';
  const floor3Group = new THREE.Group();
  floor3Group.name = 'manor-floor-3';
  const roofGroup = new THREE.Group();
  roofGroup.name = 'manor-roofs';

  root.add(floor1Group, floor2Group, floor3Group, roofGroup);

  // Fixed-size PointLight pool (F-08 / §5.1): the renderer supplies a
  // tier-specific budget so desktop, mobile, and software WebGL keep a stable
  // light count without exceeding their shader / fragment workload limits.
  const glowLightPool: THREE.PointLight[] = [];
  for (let i = 0; i < pointLightBudget; i++) {
    const pooled = new THREE.PointLight('#ffd48a', 0, 7.8, 1.6);
    root.add(pooled);
    glowLightPool.push(pooled);
  }
  let glowSlot = 0;
  const acquireGlowLight = (
    color: string,
    intensity: number,
    distance: number,
    decay: number,
  ): THREE.PointLight | null => {
    if (glowSlot >= glowLightPool.length) return null;
    const light = glowLightPool[glowSlot++];
    light.color.set(color);
    light.intensity = intensity;
    light.distance = distance;
    light.decay = decay;
    return light;
  };

  const roomHitTargets: THREE.Mesh[] = [];
  const itemGroups = new Map<string, THREE.Group>();
  const roomGlowLights = new Map<string, THREE.PointLight>();
  const windowMaterials: THREE.MeshStandardMaterial[] = [];
  const smokePuffs: ManorSceneHandles['smokePuffs'] = [];

  // Build reusable sculpted geometry prototypes scoped to this manor instance
  const shingleGeo = createScallopedShingleGeometry(0.5, 0.56, 0.088);
  const rectTileGeo = createBeveledRectTileGeometry(0.52, 0.5, 0.082);
  const leafGeo = createSculptedLeafGeometry(0.28, 0.16);
  const flowerGeo = createFivePetalFlowerGeometry(0.115);
  const balusterGeo = createBalusterGeometry(0.88);
  const rockGeos = [
    createSculptedRockGeometry(11, 0.68),
    createSculptedRockGeometry(29, 0.62),
    createSculptedRockGeometry(47, 0.72),
  ];

  // Shared materials
  const extWallMat = matStd(state.exteriorWallColor, {
    bumpMap: textures.plasterBump,
    bumpScale: 0.055,
    roughness: 0.88,
  });
  const roofUnderlayMat = matStd(state.roofColor, {
    bumpMap: textures.shingleBump,
    bumpScale: 0.1,
    roughness: 0.76,
    metalness: 0.04,
  });
  const roofAccentUnderlayMat = matStd(state.roofAccentColor, {
    bumpMap: textures.shingleBump,
    bumpScale: 0.1,
    roughness: 0.76,
    metalness: 0.04,
  });
  const timberMat = matStd('#8d6445', { roughness: 0.8 });
  const darkTimberMat = matStd('#63412b', { roughness: 0.84 });
  const stoneMat = matStd('#918a7f', {
    bumpMap: textures.plasterBump,
    bumpScale: 0.09,
    roughness: 0.94,
  });
  const brassMat = new THREE.MeshPhysicalMaterial({
    color: '#cfa456',
    roughness: 0.24,
    metalness: 0.86,
    clearcoat: 0.35,
  });
  const theme = getManorTheme(state.themeId);
  const mossMat = matStd(theme.scene.grassTint, {
    map: textures.mossGround,
    roughness: 0.95,
  });
  const vineStemMat = matStd('#596e3d', { roughness: 0.9 });
  const ivyPalette = ['#5e7d44', '#719152', '#4f6d38', '#86a361'];

  // =========================================================================
  // 1. HIGH-RESOLUTION SCULPTED MOSSY HILLSIDE BASE & LUSH GARDEN
  // =========================================================================
  const gardenGroup = new THREE.Group();
  gardenGroup.name = 'garden-hillside';
  root.add(gardenGroup);

  // Sculpted organic hillside diorama mound (expanded for the larger manor rooms)
  const mound = new THREE.Mesh(
    createSculptedHillsideGeometry(
      11.3,
      13.4,
      1.75,
      isMobileTier ? 48 : 96,
      isMobileTier ? 8 : 14,
    ),
    mossMat,
  );
  mound.position.set(0.25, -0.86, 0.8);
  mound.receiveShadow = true;
  mound.castShadow = true;
  gardenGroup.add(mound);

  // Softly contoured foundation terrace mound under house
  const terrace = new THREE.Mesh(
    createSculptedHillsideGeometry(
      8.2,
      9.2,
      0.62,
      isMobileTier ? 36 : 72,
      isMobileTier ? 3 : 6,
    ),
    mossMat,
  );
  terrace.position.set(-0.2, 0.14, -0.2);
  terrace.scale.set(1.04, 1, 0.88);
  terrace.receiveShadow = true;
  gardenGroup.add(terrace);

  // Layered displaced natural boulders wrapping rim & front cliff outcrop (3 rock variants)
  const rockCols = ['#847c71', '#968f83', '#6e685e', '#a39a8c', '#7c846d', '#8e8475'];
  const rocksPerGeo = isMobileTier ? 20 : 38;
  const dummy = new THREE.Object3D();
  const rCol = new THREE.Color();

  rockGeos.forEach((rg, gIdx) => {
    const rMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.93 });
    const inst = new THREE.InstancedMesh(rg, rMat, rocksPerGeo);
    for (let i = 0; i < rocksPerGeo; i++) {
      const a = ((i * 3 + gIdx) / (rocksPerGeo * 3)) * Math.PI * 2 + (rand() - 0.5) * 0.12;
      const isFrontCliff = Math.sin(a) > 0.45 && Math.abs(Math.cos(a)) < 0.78;
      const radialBoost = isFrontCliff ? 9.4 + rand() * 1.6 : 10.2 + rand() * 1.65;
      const rx = Math.cos(a) * radialBoost * 1.1;
      const rz = Math.sin(a) * radialBoost * 0.84 + 0.72;
      const skipPath = rz > 4.4 && Math.abs(rx - 0.05) < 1.55;
      const layer = i % 2;
      const baseH = skipPath ? -0.98 : layer === 0 ? -0.46 : -0.1;
      dummy.position.set(rx, baseH + (rand() - 0.5) * 0.25, rz);
      const sx = 0.72 + rand() * 0.95;
      const sy = 0.52 + rand() * 0.62;
      const sz = 0.68 + rand() * 0.88;
      dummy.scale.set(sx, sy, sz);
      dummy.rotation.set(rand() * 1.2, rand() * Math.PI * 2, rand() * 0.8);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      rCol.set(rockCols[Math.floor(rand() * rockCols.length)]);
      inst.setColorAt(i, rCol);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.castShadow = true;
    inst.receiveShadow = true;
    gardenGroup.add(inst);
  });

  // Winding beveled flagstone stepping-stone path + tiny moss pebbles between stones
  const stonePositions: Array<[number, number, number, number, number]> = [
    [-0.1, 0.04, 6.65, 0.72, 0.2],
    [0.28, 0.06, 5.82, 0.64, -0.35],
    [-0.22, 0.08, 5.05, 0.6, 0.4],
    [0.18, 0.1, 4.3, 0.62, -0.18],
    [-0.15, 0.12, 3.6, 0.58, 0.3],
    [-0.42, 0.14, 2.95, 0.54, -0.25],
    [0.45, 0.15, 2.75, 0.56, 0.15],
    [1.15, 0.18, 2.55, 0.58, -0.3],
    [1.7, 0.2, 2.45, 0.52, 0.22],
    [-1.25, 0.12, 3.65, 0.48, 0.4],
    [-2.05, 0.11, 4.15, 0.46, -0.1],
    [-2.75, 0.1, 4.75, 0.4, 0.5],
    [2.15, 0.12, 3.75, 0.46, -0.2],
    [2.85, 0.11, 4.35, 0.42, 0.32],
  ];
  const flagstoneGeo = roundedBox(1.15, 0.16, 0.82, 0.065, 1);
  stonePositions.forEach(([x, y, z, s, rotY], idx) => {
    const st = new THREE.Mesh(
      flagstoneGeo,
      matStd(idx % 3 === 0 ? '#cfc7ba' : idx % 3 === 1 ? '#beb6a8' : '#b2aa9c', { roughness: 0.92 }),
    );
    st.position.set(x, Math.max(y, sampleHillHeight(x, z) + 0.02), z);
    st.scale.set(s * (0.95 + (idx % 2) * 0.15), 1, s * (0.85 + (idx % 3) * 0.08));
    st.rotation.set((rand() - 0.5) * 0.05, rotY, (rand() - 0.5) * 0.05);
    st.receiveShadow = true;
    st.castShadow = true;
    gardenGroup.add(st);
  });

  // Pebbles along the edges of the path
  const pebbleGeo = new THREE.SphereGeometry(0.11, 7, 5);
  const pebbleMat = matStd('#9f978b', { roughness: 0.95 });
  const pebbles = new THREE.InstancedMesh(pebbleGeo, pebbleMat, 48);
  for (let i = 0; i < 48; i++) {
    const base = stonePositions[i % stonePositions.length];
    const side = i % 2 === 0 ? 1 : -1;
    const px = base[0] + side * (0.5 + rand() * 0.36);
    const pz = base[2] + (rand() - 0.5) * 0.65;
    dummy.position.set(px, sampleHillHeight(px, pz) + 0.02, pz);
    dummy.scale.set(0.7 + rand() * 0.9, 0.42 + rand() * 0.25, 0.7 + rand() * 0.8);
    dummy.rotation.set(0, rand() * Math.PI, 0);
    dummy.updateMatrix();
    pebbles.setMatrixAt(i, dummy.matrix);
  }
  pebbles.instanceMatrix.needsUpdate = true;
  pebbles.computeBoundingSphere();
  gardenGroup.add(pebbles);

  // Smooth rounded shrub tufts (InstancedMesh)
  const bushCount = isMobileTier ? 72 : 140;
  const bushGeo = new THREE.SphereGeometry(0.32, 6, 4);
  const bushMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9 });
  const bushes = new THREE.InstancedMesh(bushGeo, bushMat, bushCount);
  const bushPalette = ['#6a8148', '#809657', '#5c7240', '#96a868', '#738b4e'];

  for (let i = 0; i < bushCount; i++) {
    const a = rand() * Math.PI * 2;
    const isFront = Math.sin(a) > 0.25;
    const rad = isFront ? 5.6 + rand() * 4.8 : 6.8 + rand() * 3.8;
    let bx = Math.cos(a) * rad * 1.1;
    let bz = Math.sin(a) * rad * 0.8 + 0.65;
    if (bz > 2.2 && Math.abs(bx) < 1.35) bx += bx < 0 ? -1.85 : 1.85;
    const by = sampleHillHeight(bx, bz) + 0.12;
    dummy.position.set(bx, by, bz);
    dummy.scale.set(0.72 + rand() * 0.78, 0.52 + rand() * 0.48, 0.72 + rand() * 0.78);
    dummy.rotation.set(rand() * 1.5, rand() * 3, rand() * 1.5);
    dummy.updateMatrix();
    bushes.setMatrixAt(i, dummy.matrix);
    rCol.set(bushPalette[Math.floor(rand() * bushPalette.length)]);
    bushes.setColorAt(i, rCol);
  }
  bushes.instanceMatrix.needsUpdate = true;
  if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
  bushes.computeBoundingSphere();
  bushes.castShadow = true;
  bushes.receiveShadow = true;
  gardenGroup.add(bushes);

  // Sculpted fern leaf rosettes flanking rocks, path, and tree roots
  const fernCount = isMobileTier ? 96 : 240;
  const fernMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.82,
    side: THREE.DoubleSide,
  });
  const ferns = new THREE.InstancedMesh(leafGeo, fernMat, fernCount);
  const fernPalette = ['#617d45', '#769354', '#54703c', '#8aa366'];
  for (let i = 0; i < fernCount; i++) {
    const cluster = i % 40;
    const a = (cluster / 40) * Math.PI * 2 + 0.15;
    const rad = 6.0 + ((cluster * 17) % 10) * 0.38;
    let cx = Math.cos(a) * rad * 1.1;
    let cz = Math.sin(a) * rad * 0.82 + 0.65;
    if (cz > 2.4 && Math.abs(cx) < 1.35) cx += cx < 0 ? -1.8 : 1.8;
    const cy = sampleHillHeight(cx, cz) + 0.08;
    const leafIdx = i % 6;
    const la = (leafIdx / 6) * Math.PI * 2 + rand() * 0.4;
    dummy.position.set(cx + Math.cos(la) * 0.08, cy + 0.08, cz + Math.sin(la) * 0.08);
    dummy.rotation.set(0.45 + rand() * 0.45, -la + Math.PI / 2, (rand() - 0.5) * 0.2);
    dummy.scale.setScalar(1.0 + rand() * 0.8);
    dummy.updateMatrix();
    ferns.setMatrixAt(i, dummy.matrix);
    rCol.set(fernPalette[Math.floor(rand() * fernPalette.length)]);
    ferns.setColorAt(i, rCol);
  }
  ferns.instanceMatrix.needsUpdate = true;
  if (ferns.instanceColor) ferns.instanceColor.needsUpdate = true;
  ferns.computeBoundingSphere();
  gardenGroup.add(ferns);

  // 380+ Sculpted 5-petal wildflowers with golden stamen centers!
  const flowerCount = isMobileTier ? 96 : 380;
  const flMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.68 });
  const flowers = new THREE.InstancedMesh(flowerGeo, flMat, flowerCount);
  const centerGeo = new THREE.IcosahedronGeometry(0.036, 0);
  const centerMat = matStd('#f0ca4d', { roughness: 0.65 });
  const flowerCenters = new THREE.InstancedMesh(centerGeo, centerMat, flowerCount);
  const flowerPalette = ['#b495cc', '#f3da74', '#e59fb3', '#f7f2e5', '#99b3dc', '#d5a8db'];

  for (let i = 0; i < flowerCount; i++) {
    const a = rand() * Math.PI * 2;
    const rad = 5.6 + rand() * 5.2;
    let fx = Math.cos(a) * rad * 1.1;
    let fz = Math.sin(a) * rad * 0.82 + 0.65;
    if (fz > 2.2 && Math.abs(fx) < 1.25) fx += fx < 0 ? -1.75 : 1.75;
    const fy = sampleHillHeight(fx, fz) + 0.26 + rand() * 0.24;
    const s = 0.72 + rand() * 0.78;
    dummy.position.set(fx, fy, fz);
    dummy.rotation.set((rand() - 0.5) * 0.5, rand() * Math.PI * 2, (rand() - 0.5) * 0.5);
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    flowers.setMatrixAt(i, dummy.matrix);
    rCol.set(flowerPalette[Math.floor(rand() * flowerPalette.length)]);
    flowers.setColorAt(i, rCol);

    dummy.position.set(fx, fy + 0.03 * s, fz);
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    flowerCenters.setMatrixAt(i, dummy.matrix);
  }
  flowers.instanceMatrix.needsUpdate = true;
  if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
  flowers.computeBoundingSphere();
  flowerCenters.instanceMatrix.needsUpdate = true;
  flowerCenters.computeBoundingSphere();
  gardenGroup.add(flowers, flowerCenters);

  // Smooth sculpted spotted red-and-white toadstool mushrooms
  const mushroomCoords: Array<[number, number, number, number]> = [
    [-6.15, 0.05, 3.65, 1.05],
    [-5.45, 0.12, 4.45, 0.72],
    [-5.85, 0.1, 4.15, 0.54],
    [5.25, 0.08, 4.25, 0.96],
    [5.85, 0.08, 3.55, 0.68],
    [4.75, 0.1, 4.65, 0.52],
    [-4.1, 0.14, 4.95, 0.62],
    [-7.15, 0.04, 2.35, 0.85],
    [6.65, 0.05, 2.45, 0.75],
    [3.85, 0.1, 5.45, 0.6],
    [-2.95, 0.08, 5.65, 0.56],
    [2.1, 0.06, 6.0, 0.5],
  ];
  const mCapGeo = createMushroomCapGeometry(0.32);
  const mCapMat = matStd('#c85a50', { roughness: 0.56, metalness: 0.02 });
  const mStemMat = matStd('#f2e7d2', { roughness: 0.8 });
  const mSpotGeo = new THREE.SphereGeometry(0.054, 6, 4);

  mushroomCoords.forEach(([mx, , mz, ms], idx) => {
    const mg = new THREE.Group();
    const my = sampleHillHeight(mx, mz) - 0.02;
    const stemCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(idx % 2 === 0 ? 0.04 : -0.04, 0.18, 0.02),
      new THREE.Vector3(0, 0.36, 0),
    ]);
    const stem = new THREE.Mesh(
      new THREE.TubeGeometry(stemCurve, 12, 0.1, 14, false),
      mStemMat,
    );
    mg.add(stem);
    const cap = new THREE.Mesh(mCapGeo, mCapMat);
    cap.position.y = 0.28;
    mg.add(cap);
    for (let s = 0; s < 7; s++) {
      const ang = (s * Math.PI * 2) / 7 + idx * 0.4;
      const ringR = s % 2 === 0 ? 0.15 : 0.24;
      const spotY = s % 2 === 0 ? 0.47 : 0.39;
      const sp = new THREE.Mesh(mSpotGeo, mStemMat);
      sp.position.set(Math.cos(ang) * ringR, spotY, Math.sin(ang) * ringR);
      sp.scale.set(1, 0.42, 1);
      mg.add(sp);
    }
    mg.position.set(mx, my, mz);
    mg.scale.setScalar(ms);
    mg.rotation.y = idx * 0.9;
    markShadows(mg, true, true);
    gardenGroup.add(mg);
  });

  // Hero gnarled storybook oak trees framing the enlarged manor
  const rightOak = buildStorybookTree(1.28, 913, true, flowerGeo, isMobileTier);
  rightOak.position.set(8.55, 0.08, -0.35);
  gardenGroup.add(rightOak);

  const leftTree = buildStorybookTree(0.8, 471, false, flowerGeo, isMobileTier);
  leftTree.position.set(-8.45, 0.1, 0.65);
  gardenGroup.add(leftTree);

  // Tall clustered lavender flower spikes flanking the garden banks & rocks
  const lavCount = isMobileTier ? 48 : 96;
  const lavStemGeo = new THREE.CylinderGeometry(0.014, 0.02, 0.56, 6);
  const lavStemMat = matStd('#607a49', { roughness: 0.88 });
  const lavStems = new THREE.InstancedMesh(lavStemGeo, lavStemMat, lavCount);
  const lavSpikeGeo = new THREE.CapsuleGeometry(0.048, 0.24, 3, 6);
  const lavSpikeMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.72 });
  const lavSpikes = new THREE.InstancedMesh(lavSpikeGeo, lavSpikeMat, lavCount);
  const lavPalette = ['#9c82bf', '#b398d1', '#8e73b3', '#c4a8dd', '#a687c7'];

  for (let i = 0; i < lavCount; i++) {
    const cluster = i % 16;
    const ang = (cluster / 16) * Math.PI * 2 + 0.22;
    const rad = 6.6 + ((cluster * 13) % 7) * 0.46;
    let lx = Math.cos(ang) * rad * 1.1 + (rand() - 0.5) * 0.55;
    let lz = Math.sin(ang) * rad * 0.82 + 0.65 + (rand() - 0.5) * 0.55;
    if (lz > 2.6 && Math.abs(lx) < 1.55) lx += lx < 0 ? -1.9 : 1.9;
    const ly = sampleHillHeight(lx, lz);
    const s = 0.8 + rand() * 0.52;
    const tiltX = (rand() - 0.5) * 0.28;
    const tiltZ = (rand() - 0.5) * 0.28;

    dummy.position.set(lx, ly + 0.24 * s, lz);
    dummy.rotation.set(tiltX, rand() * Math.PI, tiltZ);
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    lavStems.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lx + Math.sin(tiltZ) * 0.1, ly + 0.52 * s, lz + Math.sin(tiltX) * 0.1);
    dummy.scale.set(s * 0.92, s * 1.08, s * 0.92);
    dummy.updateMatrix();
    lavSpikes.setMatrixAt(i, dummy.matrix);
    rCol.set(lavPalette[Math.floor(rand() * lavPalette.length)]);
    lavSpikes.setColorAt(i, rCol);
  }
  lavStems.instanceMatrix.needsUpdate = true;
  lavSpikes.instanceMatrix.needsUpdate = true;
  if (lavSpikes.instanceColor) lavSpikes.instanceColor.needsUpdate = true;
  lavStems.computeBoundingSphere();
  lavSpikes.computeBoundingSphere();
  gardenGroup.add(lavStems, lavSpikes);

  // Cute wrought-iron garden lantern post welcoming visitors along the stepping-stone path
  const pathLamp = new THREE.Group();
  pathLamp.position.set(-1.38, sampleHillHeight(-1.38, 4.35), 4.35);
  const plBase = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 0.22, 12), stoneMat);
  plBase.position.y = 0.11;
  pathLamp.add(plBase);
  const plPost = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.048, 1.38, 10), darkTimberMat);
  plPost.position.y = 0.85;
  pathLamp.add(plPost);
  const plArmCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 1.44, 0),
    new THREE.Vector3(0.22, 1.62, 0),
    new THREE.Vector3(0.36, 1.5, 0),
  ]);
  pathLamp.add(new THREE.Mesh(new THREE.TubeGeometry(plArmCurve, 12, 0.022, 8, false), brassMat));
  const plGlow = new THREE.Mesh(
    roundedBox(0.18, 0.24, 0.18, 0.03, 1),
    matStd('#ffe39c', { emissive: '#ffbd45', emissiveIntensity: 1.6, roughness: 0.18 }),
  );
  plGlow.position.set(0.36, 1.34, 0);
  pathLamp.add(plGlow);
  const plCap = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.12, 8), brassMat);
  plCap.position.set(0.36, 1.5, 0);
  pathLamp.add(plCap);
  markShadows(pathLamp, true, true);
  gardenGroup.add(pathLamp);

  // Soft outer diorama shadow & theme-matched cream/twilight floor skirt
  const groundShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(29, 23),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: theme.ui.isDark ? 0.55 : 0.36,
    }),
  );
  groundShadow.rotation.x = -Math.PI / 2;
  groundShadow.position.y = -1.62;
  gardenGroup.add(groundShadow);

  const skirt = new THREE.Mesh(
    new THREE.CircleGeometry(38, 64),
    matStd(theme.scene.skirtColor, { roughness: 1.0, metalness: 0.0 }),
  );
  skirt.rotation.x = -Math.PI / 2;
  skirt.position.y = -1.63;
  skirt.receiveShadow = true;
  root.add(skirt);

  // =========================================================================
  // 2. BUILD EACH ROOM SHELL (CUSTOMIZABLE WALLS, FLOORS, RUGS, HIT PLANES)
  // =========================================================================
  const buildRoomShell = (room: ManorRoom, targetGroup: THREE.Group) => {
    const { cx, cy, cz, width, depth, height } = room.bounds;
    const roomG = new THREE.Group();
    roomG.name = `room-shell-${room.id}`;

    const floorTex = getFloorTexture(textures, room.floorMaterial);
    const floorMat = matStd('#ffffff', {
      map: floorTex,
      roughness: 0.72,
      metalness: 0.04,
    });
    const wallMat = matStd(room.wallColor, {
      bumpMap: textures.plasterBump,
      bumpScale: 0.045,
      roughness: 0.88,
    });
    const trimMat = matStd(room.trimColor, { roughness: 0.76 });

    if (room.id === 'turret') {
      // Virtual File System (VFS Vault) full 2.8m lower room directly beneath Cozy Parlor (y = 0.0 .. 2.8)
      // plus the attached 2.8m tall turret bay whose eaves align flush with VFS Vault top (y = 2.8)!
      const bayR = 1.46;
      const tBaseY = 0.0;
      const tWallH = 2.8;
      const tZ = cz + 0.15;

      // Full rectangular 2.8m lower room shell tucked snugly under Cozy Parlor floor slab (x: 0.65..5.55, y: 0.0..2.8)
      // Stopping cleanly behind the hollow round turret bay so the glowing bay interior shows through the twin windows!
      const vfsBody = new THREE.Mesh(roundedBox(4.86, 2.8, 4.55, 0.04, 1), extWallMat);
      vfsBody.position.set(3.1, 1.4, -0.32);
      roomG.add(vfsBody);
      // Interior VFS floor slab & faint recessed molding skirt
      const vfsBasePlinth = new THREE.Mesh(roundedBox(5.0, 0.32, 4.7, 0.03, 1), stoneMat);
      vfsBasePlinth.position.set(3.1, 0.14, -0.32);
      roomG.add(vfsBasePlinth);
      // Cozy side arched window peeking into the tall VFS Vault behind the turret
      const vfsSideWin = buildArchedWindow(
        0.78,
        1.28,
        state.shutterColor,
        room.trimColor,
        textures.windowGlow,
        windowMaterials,
        leafGeo,
        flowerGeo,
        false,
        false,
      );
      vfsSideWin.position.set(5.55, 0.78, -1.35);
      vfsSideWin.rotation.y = Math.PI / 2;
      roomG.add(vfsSideWin);

      // Stone foundation cylinder & dark recessed footing ring
      const base = new THREE.Mesh(new THREE.CylinderGeometry(bayR + 0.06, bayR + 0.18, 0.56, 32), stoneMat);
      base.position.set(cx, tBaseY + 0.14, tZ);
      roomG.add(base);
      const baseRing = new THREE.Mesh(new THREE.TorusGeometry(bayR + 0.08, 0.085, 10, 32), stoneMat);
      baseRing.rotation.x = Math.PI / 2;
      baseRing.position.set(cx, tBaseY + 0.28, tZ);
      roomG.add(baseRing);

      // Chunky molded waist plinth ring directly under the twin bay windows
      const plinthRing = new THREE.Mesh(
        new THREE.TorusGeometry(bayR + 0.055, 0.082, 12, 36),
        matStd('#cab9a7', { roughness: 0.84 }),
      );
      plinthRing.rotation.x = Math.PI / 2;
      plinthRing.position.set(cx, tBaseY + 0.58, tZ);
      roomG.add(plinthRing);

      const tFloor = new THREE.Mesh(new THREE.CylinderGeometry(bayR - 0.02, bayR - 0.02, 0.14, 32), floorMat);
      tFloor.position.set(cx, tBaseY + 0.1, tZ);
      roomG.add(tFloor);

      // Curved lavender-plaster bay wall running the FULL 2.8m height up to Cozy Parlor floor slab!
      const bayWall = new THREE.Mesh(
        new THREE.CylinderGeometry(bayR, bayR, tWallH, 36, 1, true, -Math.PI * 0.45, Math.PI * 1.56),
        extWallMat,
      );
      bayWall.material.side = THREE.DoubleSide;
      bayWall.position.set(cx, tBaseY + tWallH / 2, tZ);
      roomG.add(bayWall);

      // Curved back wood collar tying turret cleanly against VFS Vault front wall
      const seamCollar = new THREE.Mesh(roundedBox(0.36, tWallH + 0.12, 0.72, 0.04, 1), timberMat);
      seamCollar.position.set(cx - bayR + 0.04, tBaseY + tWallH / 2, tZ - 0.32);
      roomG.add(seamCollar);

      // 2 stately glowing arched front windows sized naturally for the 2.8m turret bay
      for (const ang of [-0.24, 0.6]) {
        const wg = buildArchedWindow(
          0.78,
          1.56,
          state.shutterColor,
          room.trimColor,
          textures.windowGlow,
          windowMaterials,
          leafGeo,
          flowerGeo,
          false,
          false,
        );
        wg.position.set(cx + Math.sin(ang) * (bayR - 0.01), tBaseY + 0.68, tZ + Math.cos(ang) * (bayR - 0.01));
        wg.rotation.y = ang;
        roomG.add(wg);

        // Warm miniature candle glow bead visible right inside the glass panes
        const candleBead = new THREE.Mesh(
          new THREE.SphereGeometry(0.06, 10, 8),
          matStd('#fff2b8', { emissive: '#ffbd45', emissiveIntensity: 1.6, roughness: 0.1 }),
        );
        candleBead.position.set(
          cx + Math.sin(ang) * (bayR - 0.04),
          tBaseY + 1.15,
          tZ + Math.cos(ang) * (bayR - 0.04),
        );
        roomG.add(candleBead);
      }

      const midPilaster = new THREE.Mesh(roundedBox(0.18, tWallH * 0.76, 0.18, 0.025, 1), matStd('#cbb8a5', { roughness: 0.8 }));
      midPilaster.position.set(cx + Math.sin(0.18) * (bayR + 0.02), tBaseY + tWallH * 0.48, tZ + Math.cos(0.18) * (bayR + 0.02));
      midPilaster.rotation.y = 0.18;
      roomG.add(midPilaster);

      // Molded wooden eaves trim ring aligned flush with VFS Vault top (y = 2.80)
      const topTrim = new THREE.Mesh(
        new THREE.TorusGeometry(bayR + 0.06, 0.065, 10, 36),
        matStd('#b9a491', { roughness: 0.82 }),
      );
      topTrim.rotation.x = Math.PI / 2;
      topTrim.position.set(cx, tBaseY + tWallH - 0.04, tZ);
      roomG.add(topTrim);

      // Plump bell-cast split dusty-rose & sage-green dome roof (sits at y=2.72 -> apex y=4.00)
      const tDome = buildConicalShingledRoof(
        bayR + 0.34,
        1.28,
        state.roofColor,
        state.roofAccentColor,
        shingleGeo,
        roofAccentUnderlayMat,
        7721,
        isMobileTier ? 3 : 5,
        { withFinial: false, splitRoseSage: true, bellCastSag: 0.3 },
      );
      tDome.position.set(cx, tBaseY + tWallH - 0.08, tZ);
      roomG.add(tDome);

      // Thick sculpted sage-green flashing curb arching along the left seam down onto the front porch lip
      const curbMat = matStd(state.roofAccentColor, { roughness: 0.72 });
      const curbCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(cx - bayR * 0.94, tBaseY + tWallH - 0.04, tZ + bayR * 0.56),
        new THREE.Vector3(cx - bayR * 0.84, tBaseY + tWallH + 0.44, tZ + bayR * 0.24),
        new THREE.Vector3(cx - bayR * 0.54, tBaseY + tWallH + 0.92, tZ - bayR * 0.12),
        new THREE.Vector3(cx - bayR * 0.1, tBaseY + tWallH + 1.24, tZ - bayR * 0.38),
      ]);
      const curb = new THREE.Mesh(new THREE.TubeGeometry(curbCurve, 16, 0.155, 8, false), curbMat);
      roomG.add(curb);
      for (const endPt of [curbCurve.getPoint(0), curbCurve.getPoint(1)]) {
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.156, 14, 10), curbMat);
        cap.position.copy(endPt);
        roomG.add(cap);
      }

      // Lush miniature flowerbed cluster hugging right outer curve of the turret base
      const fCols = ['#d996ad', '#e6dc7e', '#b99cd4', '#e8b6a2'];
      for (let i = 0; i < 8; i++) {
        const fa = 0.78 + i * 0.24;
        const fr = bayR + 0.32 + (i % 2) * 0.22;
        const lf = new THREE.Mesh(leafGeo, matStd(i % 2 === 0 ? '#5e7e46' : '#739457', { roughness: 0.82, side: THREE.DoubleSide }));
        lf.position.set(cx + Math.sin(fa) * fr, 0.14, tZ + Math.cos(fa) * fr);
        lf.rotation.set(0.65, -fa + Math.PI / 2, 0.15);
        lf.scale.setScalar(1.35 + (i % 3) * 0.28);
        roomG.add(lf);
        const fl = new THREE.Mesh(flowerGeo, matStd(fCols[i % fCols.length], { roughness: 0.65 }));
        fl.position.set(cx + Math.sin(fa) * (fr + 0.04), 0.32 + (i % 2) * 0.09, tZ + Math.cos(fa) * (fr + 0.04));
        fl.scale.setScalar(1.15);
        roomG.add(fl);
      }

      // Carved stone garden birdbath + tiny sculpted stone finial tucked behind turret & brackets
      const bath = new THREE.Group();
      bath.position.set(cx + bayR + 0.82, 0.08, tZ - 1.15);
      const bathPts = [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.32, 0),
        new THREE.Vector2(0.24, 0.24),
        new THREE.Vector2(0.14, 0.68),
        new THREE.Vector2(0.19, 1.02),
        new THREE.Vector2(0.42, 1.14),
        new THREE.Vector2(0.44, 1.26),
        new THREE.Vector2(0.32, 1.26),
        new THREE.Vector2(0, 1.14),
      ];
      bath.add(new THREE.Mesh(new THREE.LatheGeometry(bathPts, 20), stoneMat));
      // Tiny birdbath center garden figurine / mossy bud
      const figurine = new THREE.Mesh(
        new THREE.LatheGeometry(
          [
            new THREE.Vector2(0, 0),
            new THREE.Vector2(0.11, 0),
            new THREE.Vector2(0.09, 0.18),
            new THREE.Vector2(0.055, 0.3),
            new THREE.Vector2(0.085, 0.38),
            new THREE.Vector2(0.02, 0.5),
            new THREE.Vector2(0, 0.5),
          ],
          14,
        ),
        matStd('#9ea894', { roughness: 0.88 }),
      );
      figurine.position.y = 1.18;
      bath.add(figurine);
      roomG.add(bath);
    } else {
      // Beveled floor slab & molded front apron lip
      const slab = new THREE.Mesh(
        roundedBox(width + 0.34, 0.28, depth + 0.34, 0.03, 1),
        floorMat,
      );
      slab.position.set(cx, cy - 0.14, cz);
      roomG.add(slab);

      const lip = new THREE.Mesh(roundedBox(width + 0.4, 0.17, 0.18, 0.03, 1), trimMat);
      lip.position.set(cx, cy - 0.08, cz + depth / 2 + 0.12);
      roomG.add(lip);

      // Thick plaster cutaway walls
      const backWall = new THREE.Mesh(roundedBox(width + 0.26, height, 0.26, 0.03, 1), wallMat);
      backWall.position.set(cx, cy + height / 2, cz - depth / 2);
      roomG.add(backWall);

      const leftWall = new THREE.Mesh(roundedBox(0.26, height, depth + 0.22, 0.03, 1), wallMat);
      leftWall.position.set(cx - width / 2, cy + height / 2, cz);
      roomG.add(leftWall);

      const rightWall = new THREE.Mesh(roundedBox(0.26, height, depth + 0.22, 0.03, 1), wallMat);
      rightWall.position.set(cx + width / 2, cy + height / 2, cz);
      roomG.add(rightWall);

      // Interior molded baseboard + wainscoting rail
      const baseBoard = new THREE.Mesh(roundedBox(width, 0.18, 0.08, 0.015, 1), trimMat);
      baseBoard.position.set(cx, cy + 0.09, cz - depth / 2 + 0.15);
      roomG.add(baseBoard);
      const chairRail = new THREE.Mesh(roundedBox(width, 0.08, 0.09, 0.015, 1), trimMat);
      chairRail.position.set(cx, cy + 0.92, cz - depth / 2 + 0.15);
      roomG.add(chairRail);

      // Exposed carved corner timber posts
      for (const sx of [-width / 2, width / 2]) {
        const post = new THREE.Mesh(roundedBox(0.24, height + 0.12, 0.24, 0.032, 1), trimMat);
        post.position.set(cx + sx, cy + height / 2, cz + depth / 2);
        roomG.add(post);
      }

      // Soft woven rug
      const rug = new THREE.Mesh(
        roundedBox(width * 0.62, 0.04, depth * 0.54, 0.014, 1),
        matStd(room.rugColor, { map: textures.rugPattern, roughness: 0.94 }),
      );
      rug.position.set(cx, cy + 0.02, cz + 0.18);
      roomG.add(rug);

      // Arched exterior shuttered windows on side walls
      if (room.id === 'library') {
        const win = buildArchedWindow(
          0.95,
          1.5,
          state.shutterColor,
          room.trimColor,
          textures.windowGlow,
          windowMaterials,
          leafGeo,
          flowerGeo,
        );
        win.position.set(cx - width / 2 - 0.15, cy + 1.05, cz + 0.2);
        win.rotation.y = -Math.PI / 2;
        roomG.add(win);

        // Tall 4.6m Library Hall upper gallery shelf packed with books & glowing depth
        const upperShelf = new THREE.Mesh(roundedBox(width * 0.88, 0.08, 0.28, 0.015, 1), trimMat);
        upperShelf.position.set(cx, cy + 3.22, cz - depth / 2 + 0.28);
        roomG.add(upperShelf);
        const lBookCols = ['#b86b66', '#7b946c', '#c9a25e', '#6f859b', '#9c7d96', '#dfd2b8'];
        for (let bi = 0; bi < 10; bi++) {
          const bh = 0.28 + ((bi * 11) % 3) * 0.065;
          const bk = new THREE.Mesh(
            roundedBox(0.14, bh, 0.19, 0.01, 1),
            matStd(lBookCols[bi % lBookCols.length], { roughness: 0.78 }),
          );
          bk.position.set(cx - width * 0.35 + bi * 0.38, cy + 3.26 + bh / 2, cz - depth / 2 + 0.3);
          if (bi === 4) bk.rotation.z = 0.18;
          roomG.add(bk);
        }
        // Small glowing arched basement side window tucked beneath Library's main side window (1.0m exposed basement)
        const libCellarSideWin = buildArchedWindow(
          0.46,
          0.62,
          state.shutterColor,
          '#7c593e',
          textures.windowGlow,
          windowMaterials,
          leafGeo,
          flowerGeo,
          false,
          false,
        );
        libCellarSideWin.position.set(cx - width / 2 - 0.15, 0.22, cz + 0.2);
        libCellarSideWin.rotation.y = -Math.PI / 2;
        roomG.add(libCellarSideWin);
      } else if (room.id === 'parlor') {
        // Projecting overhanging lavender cross-gable wall box sitting cleanly ABOVE the 2.8m turret eaves!
        // With parlor cy = 2.80, height = 2.80 -> top = 5.60 (aligned with 4.6m Library Hall ceiling!).
        const gBoxW = 0.66;
        const gBoxD = 2.45;
        const gBoxZ = cz - 0.08;
        const gBoxX = cx + width / 2 + 0.22;

        // Lavender gable box side face projecting out to frame the arched side window
        const gableBox = new THREE.Mesh(
          roundedBox(gBoxW, 2.38, gBoxD, 0.035, 1),
          extWallMat,
        );
        gableBox.position.set(gBoxX, cy + 1.58, gBoxZ);
        roomG.add(gableBox);

        // Lower timber beam collar & front/back corner posts bracing the overhanging lavender wing
        const overhangFloor = new THREE.Mesh(roundedBox(gBoxW + 0.14, 0.18, gBoxD + 0.18, 0.03, 1), timberMat);
        overhangFloor.position.set(gBoxX, cy + 0.36, gBoxZ);
        roomG.add(overhangFloor);
        for (const sz of [-gBoxD / 2, gBoxD / 2]) {
          const gPost = new THREE.Mesh(roundedBox(0.18, 2.48, 0.18, 0.03, 1), matStd('#a68f7c', { roughness: 0.8 }));
          gPost.position.set(gBoxX + gBoxW / 2 - 0.06, cy + 1.6, gBoxZ + sz);
          roomG.add(gPost);
        }

        // Arched exterior glowing window with carved sage-green sill & stone eyebrow arch
        const win = buildArchedWindow(
          0.98,
          1.34,
          state.roofAccentColor,
          room.trimColor,
          textures.windowGlow,
          windowMaterials,
          leafGeo,
          flowerGeo,
          false,
          false,
        );
        win.position.set(gBoxX + gBoxW / 2 + 0.02, cy + 0.96, gBoxZ);
        win.rotation.y = Math.PI / 2;
        roomG.add(win);

        const sageSill = new THREE.Mesh(
          roundedBox(0.28, 0.14, 1.24, 0.03, 1),
          matStd(state.roofAccentColor, { roughness: 0.78 }),
        );
        sageSill.position.set(gBoxX + gBoxW / 2 + 0.1, cy + 0.88, gBoxZ);
        roomG.add(sageSill);

        const brow = new THREE.Mesh(
          new THREE.TorusGeometry(0.64, 0.068, 10, 22, Math.PI),
          matStd('#c8b6a6', { roughness: 0.85 }),
        );
        brow.rotation.y = Math.PI / 2;
        brow.position.set(gBoxX + gBoxW / 2 + 0.08, cy + 1.92, gBoxZ);
        roomG.add(brow);

        // Two heavy organic curved branching timber log brackets sweeping down behind the 2.8m turret
        const pierX = gBoxX + gBoxW / 2 - 0.08;
        const pierPost = new THREE.Mesh(roundedBox(0.28, 2.55, 0.28, 0.045, 1), timberMat);
        pierPost.position.set(pierX, 1.28, gBoxZ - gBoxD * 0.34);
        roomG.add(pierPost);
        const pierCap = new THREE.Mesh(roundedBox(0.38, 0.14, 0.38, 0.035, 1), darkTimberMat);
        pierCap.position.set(pierX, 2.58, gBoxZ - gBoxD * 0.34);
        roomG.add(pierCap);

        for (const bz of [-0.95, -0.35]) {
          const braceCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(pierX, 0.85, gBoxZ + bz),
            new THREE.Vector3(pierX - 0.04, 2.05, gBoxZ + bz * 0.85),
            new THREE.Vector3(gBoxX + 0.18, cy + 0.34, gBoxZ + bz * 0.72),
          ]);
          roomG.add(new THREE.Mesh(new THREE.TubeGeometry(braceCurve, 16, 0.125, 12, false), timberMat));
        }

        // Curved front gable timber eave plate + chunky carved corner corbel block matching reference!
        const wallPlate = new THREE.Mesh(roundedBox(0.32, 0.22, depth + 0.42, 0.03, 1), timberMat);
        wallPlate.position.set(cx + width / 2 + 0.04, cy + height - 0.02, cz);
        roomG.add(wallPlate);
        const frontCorbel = new THREE.Mesh(roundedBox(0.36, 0.4, 0.36, 0.06, 1), matStd('#b89b79', { roughness: 0.78 }));
        frontCorbel.position.set(cx + width / 2 + 0.12, cy + height - 0.18, cz + depth / 2 - 0.08);
        roomG.add(frontCorbel);

        // Exposed carved wooden cutaway ceiling rafters peeking under front edge of parlor ceiling
        for (let ri = 0; ri < 4; ri++) {
          const rx = cx - width * 0.34 + ri * (width * 0.22);
          const rafter = new THREE.Mesh(roundedBox(0.18, 0.18, 0.56, 0.03, 1), darkTimberMat);
          rafter.position.set(rx, cy + height - 0.14, cz + depth / 2 - 0.35);
          rafter.rotation.x = 0.08;
          roomG.add(rafter);
        }

        // Cute front-left miniature flowerbox resting on the Cozy Parlor floor slab edge beside the daybed!
        const fBox = new THREE.Mesh(roundedBox(0.95, 0.24, 0.32, 0.03, 1), matStd('#a66e4e', { roughness: 0.86 }));
        fBox.position.set(cx - width / 2 + 0.58, cy + 0.12, cz + depth / 2 - 0.08);
        roomG.add(fBox);
        for (let i = 0; i < 6; i++) {
          const lf = new THREE.Mesh(leafGeo, matStd(i % 2 === 0 ? '#648049' : '#7b9959', { roughness: 0.82, side: THREE.DoubleSide }));
          lf.position.set(cx - width / 2 + 0.25 + i * 0.13, cy + 0.28, cz + depth / 2 - 0.08);
          lf.rotation.set(0.6, (i - 2.5) * 0.35, 0.1);
          lf.scale.setScalar(0.8);
          roomG.add(lf);
        }

        // Hanging glowing brass cage wall lantern sconce mounted above the daybed head
        const lx = cx - 1.05;
        const ly = cy + 1.9;
        const lz = cz - depth / 2 + 0.26;
        const lArm = new THREE.Mesh(roundedBox(0.08, 0.08, 0.28, 0.02, 1), brassMat);
        lArm.position.set(lx, ly + 0.2, lz - 0.06);
        roomG.add(lArm);
        const lGlass = new THREE.Mesh(
          roundedBox(0.18, 0.26, 0.18, 0.03, 1),
          matStd('#ffe8a3', { emissive: '#ffbd45', emissiveIntensity: 1.6, roughness: 0.14 }),
        );
        lGlass.position.set(lx, ly, lz + 0.02);
        roomG.add(lGlass);
        const lRoof = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.13, 6), brassMat);
        lRoof.position.set(lx, ly + 0.18, lz + 0.02);
        roomG.add(lRoof);

        // Soft warm corner bounce light beside the pleated lamp & daybed so plaster walls glow golden!
        const cozyLampLight = acquireGlowLight(
          '#ffc866',
          room.lampIntensity * 1.95,
          5.8,
          1.5,
        );
        if (cozyLampLight) {
          cozyLampLight.position.set(cx - 0.45, cy + 1.32, cz - 1.1);
          roomG.add(cozyLampLight);
        }

        // Framed built-in dark-timber back-right alcove housing bookshelves, jars & cushioned window seat!
        const nicheZ = cz - depth / 2 + 0.3;
        const alcoveCenterX = cx + 1.02;
        for (const sx of [-1.18, 1.18]) {
          const stile = new THREE.Mesh(roundedBox(0.14, 2.38, 0.38, 0.02, 1), darkTimberMat);
          stile.position.set(alcoveCenterX + sx, cy + 1.19, nicheZ + 0.04);
          roomG.add(stile);
        }
        const alcoveBack = new THREE.Mesh(roundedBox(2.26, 2.38, 0.06, 0.01, 1), matStd('#9b734e', { roughness: 0.86 }));
        alcoveBack.position.set(alcoveCenterX, cy + 1.19, nicheZ - 0.12);
        roomG.add(alcoveBack);
        const alcoveHeader = new THREE.Mesh(roundedBox(2.5, 0.14, 0.42, 0.025, 1), darkTimberMat);
        alcoveHeader.position.set(alcoveCenterX, cy + 2.38, nicheZ + 0.04);
        roomG.add(alcoveHeader);

        for (const sy of [cy + 1.15, cy + 1.72]) {
          const shelf = new THREE.Mesh(roundedBox(2.24, 0.085, 0.36, 0.015, 1), trimMat);
          shelf.position.set(alcoveCenterX, sy, nicheZ + 0.02);
          roomG.add(shelf);
          const bCols = ['#b96f66', '#839c6d', '#d9b15e', '#7b92a6', '#e2d4bc', '#c78c5d'];
          for (let b = 0; b < 9; b++) {
            const bh = 0.22 + ((b * 7) % 3) * 0.065;
            const bk = new THREE.Mesh(
              roundedBox(0.14, bh, 0.2, 0.01, 1),
              matStd(bCols[b % bCols.length], { roughness: 0.78 }),
            );
            bk.position.set(alcoveCenterX - 0.88 + b * 0.2, sy + 0.04 + bh / 2, nicheZ + 0.04);
            if (b === 3 || b === 7) bk.rotation.z = 0.16;
            roomG.add(bk);
          }
          // Tiny warm ochre pottery jar on right end of lower shelf
          if (sy < cy + 1.4) {
            const jar = new THREE.Mesh(
              new THREE.LatheGeometry(
                [
                  new THREE.Vector2(0, 0),
                  new THREE.Vector2(0.08, 0),
                  new THREE.Vector2(0.1, 0.09),
                  new THREE.Vector2(0.055, 0.18),
                  new THREE.Vector2(0.07, 0.22),
                  new THREE.Vector2(0, 0.22),
                ],
                14,
              ),
              matStd('#d8a862', { roughness: 0.62 }),
            );
            jar.position.set(alcoveCenterX + 0.92, sy + 0.04, nicheZ + 0.05);
            roomG.add(jar);
          }
        }

        // Built-in low wooden storage bench / window seat with paneled apron & mustard cushion + bolster
        const bench = new THREE.Mesh(roundedBox(2.26, 0.48, 0.82, 0.03, 1), timberMat);
        bench.position.set(alcoveCenterX, cy + 0.24, cz - depth / 2 + 0.54);
        roomG.add(bench);
        const benchPanel = new THREE.Mesh(roundedBox(1.94, 0.26, 0.05, 0.012, 1), darkTimberMat);
        benchPanel.position.set(alcoveCenterX, cy + 0.23, cz - depth / 2 + 0.94);
        roomG.add(benchPanel);
        const cushion = new THREE.Mesh(roundedBox(2.14, 0.14, 0.72, 0.045, 1), matStd('#e4be63', { roughness: 0.88 }));
        cushion.position.set(alcoveCenterX, cy + 0.54, cz - depth / 2 + 0.54);
        roomG.add(cushion);
        const bolster = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.56, 16), matStd('#d49a68', { roughness: 0.86 }));
        bolster.rotation.x = Math.PI / 2;
        bolster.position.set(alcoveCenterX + 0.82, cy + 0.66, cz - depth / 2 + 0.54);
        roomG.add(bolster);
      } else if (room.id === 'atelier') {
        const win = buildArchedWindow(
          0.86,
          1.35,
          state.shutterColor,
          room.trimColor,
          textures.windowGlow,
          windowMaterials,
          leafGeo,
          flowerGeo,
        );
        win.position.set(cx + width / 2 + 0.15, cy + 0.95, cz - 0.25);
        win.rotation.y = Math.PI / 2;
        roomG.add(win);
        // Cute hanging wall planter mounted beside the Atelier window above the Cozy Parlor patchwork roof
        const wallPot = buildTerracottaPot(0.76, leafGeo, flowerGeo, 612);
        wallPot.position.set(cx + width / 2 + 0.24, cy + 0.82, cz + 1.45);
        roomG.add(wallPot);
      } else if (room.id === 'observatory') {
        for (const side of [-1, 1]) {
          const win = buildArchedWindow(
            0.75,
            1.15,
            state.shutterColor,
            room.trimColor,
            textures.windowGlow,
            windowMaterials,
            leafGeo,
            flowerGeo,
            false,
            false,
          );
          win.position.set(cx + side * (width / 2 + 0.14), cy + 0.6, cz);
          win.rotation.y = side * (Math.PI / 2);
          roomG.add(win);
        }
      }

      // Exposed Atelier king-post truss, diagonal braces, peg caps & turned balcony rail
      if (room.id === 'atelier') {
        const beam = new THREE.Mesh(roundedBox(width + 0.42, 0.24, 0.26, 0.03, 1), darkTimberMat);
        beam.position.set(cx, cy + height - 0.1, cz + depth / 2 - 0.08);
        roomG.add(beam);
        // Taller king post rising cleanly into the curved bell-cast ridge beam (y = 12.10)
        const kingPost = new THREE.Mesh(roundedBox(0.3, 3.15, 0.26, 0.03, 1), darkTimberMat);
        kingPost.position.set(cx, cy + height + 1.48, cz + depth / 2 - 0.1);
        roomG.add(kingPost);
        // Diagonal knee braces meeting the curved roof rafters
        for (const side of [-1, 1]) {
          const brace = new THREE.Mesh(roundedBox(2.05, 0.18, 0.2, 0.025, 1), darkTimberMat);
          brace.position.set(cx + side * 0.88, cy + height + 0.72, cz + depth / 2 - 0.1);
          brace.rotation.z = side * 0.72;
          roomG.add(brace);
        }
        // Subtle wooden peg caps
        for (const px of [-1.2, 0, 1.2]) {
          const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.3, 12), timberMat);
          peg.rotation.x = Math.PI / 2;
          peg.position.set(cx + px, cy + height - 0.1, cz + depth / 2 - 0.08);
          roomG.add(peg);
        }
        // Balcony guardrail with turned balusters overlooking the stairwell
        const rail = new THREE.Mesh(roundedBox(1.88, 0.12, 0.15, 0.03, 1), trimMat);
        rail.position.set(cx + width / 2 - 0.98, cy + 0.94, cz + depth / 2);
        roomG.add(rail);
        for (let i = 0; i < 6; i++) {
          const bal = new THREE.Mesh(balusterGeo, trimMat);
          bal.position.set(cx + width / 2 - 1.76 + i * 0.31, cy + 0.02, cz + depth / 2);
          roomG.add(bal);
        }
        // Built-in upper Atelier timber cornice shelf packed with miniature books & jars
        const shelfZ = cz - depth / 2 + 0.24;
        for (const sy of [cy + 2.38, cy + 2.86]) {
          const sPlank = new THREE.Mesh(roundedBox(width * 0.86, 0.06, 0.24, 0.015, 1), trimMat);
          sPlank.position.set(cx, sy, shelfZ);
          roomG.add(sPlank);
          const bookCols = ['#b86d66', '#7b946c', '#c9a25e', '#6f859b', '#9c7e96', '#dfd2b8'];
          for (let bi = 0; bi < 12; bi++) {
            const bx = cx - width * 0.38 + bi * (width * 0.068);
            const bh = 0.2 + ((bi * 13) % 3) * 0.055;
            const bk = new THREE.Mesh(
              roundedBox(0.11, bh, 0.16, 0.01, 1),
              matStd(bookCols[(bi + Math.round(sy)) % bookCols.length], { roughness: 0.78 }),
            );
            bk.position.set(bx, sy + 0.03 + bh / 2, shelfZ + 0.02);
            if (bi === 4 || bi === 9) bk.rotation.z = 0.16;
            roomG.add(bk);
          }
        }
        // Warm glowing brass wall sconces inside Atelier cutaway
        for (const sx of [-width * 0.3, width * 0.3]) {
          const sconcePlate = new THREE.Mesh(roundedBox(0.14, 0.22, 0.06, 0.02, 1), brassMat);
          sconcePlate.position.set(cx + sx, cy + 1.85, cz - depth / 2 + 0.15);
          roomG.add(sconcePlate);
          const sconceBulb = new THREE.Mesh(
            new THREE.SphereGeometry(0.085, 12, 10),
            matStd('#ffe8a8', { emissive: '#ffbf52', emissiveIntensity: 1.6, roughness: 0.15 }),
          );
          sconceBulb.position.set(cx + sx, cy + 1.9, cz - depth / 2 + 0.24);
          roomG.add(sconceBulb);
        }
      }

      // Alternating beveled stone corner quoins on exterior walls of ground-floor rooms
      if (room.id === 'library' || room.id === 'parlor') {
        const qSide = room.id === 'library' ? -1 : 1;
        for (let q = 0; q < 6; q++) {
          const qW = q % 2 === 0 ? 0.26 : 0.18;
          const qBlock = new THREE.Mesh(roundedBox(qW, 0.34, 0.34, 0.03, 1), stoneMat);
          qBlock.position.set(
            cx + qSide * (width / 2 + 0.11),
            cy + 0.26 + q * 0.45,
            cz + depth / 2 - 0.05,
          );
          roomG.add(qBlock);
        }
        // Tiny warm interior sconce in Library & Parlor for layered storybook depth
        const sPlate = new THREE.Mesh(roundedBox(0.13, 0.2, 0.05, 0.02, 1), brassMat);
        sPlate.position.set(cx + (room.id === 'library' ? 1.15 : -0.85), cy + 1.9, cz - depth / 2 + 0.15);
        roomG.add(sPlate);
        const sBulb = new THREE.Mesh(
          new THREE.SphereGeometry(0.078, 12, 10),
          matStd('#ffe5a0', { emissive: '#ffbd45', emissiveIntensity: 1.6, roughness: 0.15 }),
        );
        sBulb.position.set(cx + (room.id === 'library' ? 1.15 : -0.85), cy + 1.95, cz - depth / 2 + 0.23);
        roomG.add(sBulb);
      }
    }

    // Room warm interior glow PointLight — pulled from the fixed pool (F-08)
    const ptLight = acquireGlowLight(
      '#ffd48a',
      room.lampIntensity * 2.15,
      7.8,
      1.6,
    );
    if (ptLight) {
      ptLight.position.set(cx, cy + height * 0.68, cz + 0.35);
      roomG.add(ptLight);
      roomGlowLights.set(room.id, ptLight);
    }

    // Invisible click target covering the room floor
    const hitGeo = new THREE.BoxGeometry(
      room.id === 'turret' ? 2.5 : width,
      0.35,
      room.id === 'turret' ? 2.5 : depth,
    );
    const hitMesh = new THREE.Mesh(hitGeo, new THREE.MeshBasicMaterial({ visible: false }));
    hitMesh.position.set(cx, cy + 0.1, cz);
    hitMesh.userData = { kind: 'room', roomId: room.id };
    roomG.add(hitMesh);
    roomHitTargets.push(hitMesh);

    markShadows(roomG, true, true);
    targetGroup.add(roomG);
  };

  for (const room of state.rooms) {
    if (room.hidden) continue;
    const target =
      room.floor === 3
        ? floor3Group
        : room.floor === 2
          ? floor2Group
          : floor1Group;
    buildRoomShell(room, target);
  }

  // =========================================================================
  // 3. GRAND STAIRCASE, VOUSSOIR STONE ENTRY DOORWAY & CLIMBING IVY VINES
  // =========================================================================
  const stairsGroup = new THREE.Group();
  stairsGroup.name = 'center-staircase';
  const stairCX = -0.3;
  const stepCount = 13;
  for (let i = 0; i < stepCount; i++) {
    const t = i / (stepCount - 1);
    const sy = 0.18 + i * 0.44;
    const sz = 3.55 - t * 3.35;
    const tread = new THREE.Mesh(
      roundedBox(1.66, 0.22, 0.52, 0.035, 1),
      matStd(i % 2 === 0 ? '#ac7c52' : '#9d6e47', { roughness: 0.78 }),
    );
    tread.position.set(stairCX, sy, sz);
    stairsGroup.add(tread);
    const nose = new THREE.Mesh(
      roundedBox(1.7, 0.07, 0.1, 0.025, 1),
      matStd('#8b5f3c', { roughness: 0.75 }),
    );
    nose.position.set(stairCX, sy + 0.08, sz + 0.22);
    stairsGroup.add(nose);
  }

  // Smooth curved handrails, turned balusters & brass cage newel lanterns climbing to Atelier y = 5.60
  for (const side of [-0.86, 0.86]) {
    const railCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(stairCX + side, 1.05, 3.72),
      new THREE.Vector3(stairCX + side, 3.48, 1.92),
      new THREE.Vector3(stairCX + side, 6.02, 0.16),
    ]);
    stairsGroup.add(
      new THREE.Mesh(new THREE.TubeGeometry(railCurve, 18, 0.082, 8, false), darkTimberMat),
    );
    for (let b = 0; b < 10; b++) {
      const u = 0.08 + (b / 9) * 0.84;
      const pt = railCurve.getPoint(u);
      const bal = new THREE.Mesh(balusterGeo, timberMat);
      bal.position.set(pt.x, pt.y - 0.86, pt.z);
      stairsGroup.add(bal);
    }

    const post = new THREE.Mesh(roundedBox(0.28, 1.24, 0.28, 0.03, 1), stoneMat);
    post.position.set(stairCX + side, 0.62, 3.82);
    stairsGroup.add(post);
    const postCap = new THREE.Mesh(roundedBox(0.36, 0.11, 0.36, 0.025, 1), stoneMat);
    postCap.position.set(stairCX + side, 1.26, 3.82);
    stairsGroup.add(postCap);
    const lanternGlass = new THREE.Mesh(
      roundedBox(0.22, 0.28, 0.22, 0.025, 1),
      matStd('#ffe28c', { emissive: '#ffbd45', emissiveIntensity: 1.6, roughness: 0.18 }),
    );
    lanternGlass.position.set(stairCX + side, 1.45, 3.82);
    stairsGroup.add(lanternGlass);
    for (const cx of [-0.12, 0.12]) {
      for (const cz of [-0.12, 0.12]) {
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.32, 8), brassMat);
        bar.position.set(stairCX + side + cx, 1.45, 3.82 + cz);
        stairsGroup.add(bar);
      }
    }
    const lCap = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.18, 8), brassMat);
    lCap.position.set(stairCX + side, 1.68, 3.82);
    stairsGroup.add(lCap);
  }

  // Full 2.8m VFS Vault front facade sitting cleanly beneath Cozy Parlor slab (y = 0.0 .. 2.80)!
  const doorGroup = new THREE.Group();
  doorGroup.position.set(2.15, 0.0, 2.15);
  const archWall = new THREE.Mesh(roundedBox(2.96, 2.8, 0.48, 0.04, 1), extWallMat);
  archWall.position.y = 1.4;
  doorGroup.add(archWall);

  // Carved wooden lintel trim meeting the underside of the Cozy Parlor floor slab at y = 2.80
  const doorCornice = new THREE.Mesh(roundedBox(3.04, 0.14, 0.54, 0.025, 1), timberMat);
  doorCornice.position.set(0, 2.74, 0.02);
  doorGroup.add(doorCornice);

  const voussoir = createVoussoirArch(0.62, 0.24, 0.2, 9, ['#989185', '#878074', '#a59e90']);
  voussoir.position.set(-0.34, 1.24, 0.25);
  doorGroup.add(voussoir);

  const doorPanel = new THREE.Mesh(roundedBox(1.12, 1.72, 0.13, 0.03, 1), matStd('#9a6942', { roughness: 0.78 }));
  doorPanel.position.set(-0.34, 0.86, 0.2);
  doorGroup.add(doorPanel);

  // Door arch top plank inlay + wrought-iron strap hinges + brass ring knocker + warm porch sconce
  const doorArchTop = new THREE.Mesh(
    new THREE.CylinderGeometry(0.56, 0.56, 0.13, 22, 1, false, 0, Math.PI),
    matStd('#9a6942', { roughness: 0.78 }),
  );
  doorArchTop.rotation.z = Math.PI / 2;
  doorArchTop.rotation.y = Math.PI / 2;
  doorArchTop.position.set(-0.34, 1.24, 0.2);
  doorGroup.add(doorArchTop);

  for (const hy of [0.46, 0.96]) {
    const strap = new THREE.Mesh(roundedBox(0.46, 0.05, 0.03, 0.008, 1), matStd('#433e3b', { roughness: 0.5, metalness: 0.7 }));
    strap.position.set(-0.62, hy, 0.28);
    doorGroup.add(strap);
  }
  const knocker = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.013, 8, 18), brassMat);
  knocker.position.set(-0.02, 0.74, 0.29);
  doorGroup.add(knocker);

  const doorWin = new THREE.Mesh(
    new THREE.CircleGeometry(0.19, 20),
    matStd('#ffe39c', { emissive: '#ffbd45', emissiveIntensity: 1.6 }),
  );
  doorWin.position.set(-0.34, 1.42, 0.28);
  doorGroup.add(doorWin);
  const doorWinRim = new THREE.Mesh(new THREE.TorusGeometry(0.195, 0.024, 8, 22), darkTimberMat);
  doorWinRim.position.set(-0.34, 1.42, 0.285);
  doorGroup.add(doorWinRim);

  // Small brass wall lantern sconce beside the stately VFS Vault entry door
  const dLantern = new THREE.Mesh(
    roundedBox(0.16, 0.24, 0.16, 0.02, 1),
    matStd('#ffe699', { emissive: '#ffbd45', emissiveIntensity: 1.6 }),
  );
  dLantern.position.set(-1.14, 1.38, 0.34);
  doorGroup.add(dLantern);
  const dLanternCap = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.11, 6), brassMat);
  dLanternCap.position.set(-1.14, 1.55, 0.34);
  doorGroup.add(dLanternCap);

  // Curved doorstep slab
  const doorstep = new THREE.Mesh(roundedBox(1.36, 0.16, 0.56, 0.04, 1), stoneMat);
  doorstep.position.set(-0.34, 0.04, 0.44);
  doorGroup.add(doorstep);

  // Tall glowing arched window next to front door looking into the 2.8m VFS Vault!
  const sideDoorWin = buildArchedWindow(
    0.72,
    1.22,
    state.shutterColor,
    '#8d6445',
    textures.windowGlow,
    windowMaterials,
    leafGeo,
    flowerGeo,
    false,
    false,
  );
  sideDoorWin.position.set(0.84, 0.68, 0.25);
  doorGroup.add(sideDoorWin);
  stairsGroup.add(doorGroup);

  // Lush cascading ivy garland draping horizontally right along the Cozy Parlor floor slab lip (y = 2.80)
  // above the VFS Vault doorway & arched window, tumbling down beside the turret!
  stairsGroup.add(
    createIvyVine(
      [
        new THREE.Vector3(0.95, 1.92, 2.38),
        new THREE.Vector3(1.18, 2.74, 2.42),
        new THREE.Vector3(1.98, 2.78, 2.46),
        new THREE.Vector3(2.92, 2.66, 2.46),
        new THREE.Vector3(3.48, 2.24, 2.44),
        new THREE.Vector3(3.58, 1.55, 2.38),
      ],
      48,
      301,
      leafGeo,
      vineStemMat,
      ivyPalette,
    ),
  );
  stairsGroup.add(
    createIvyVine(
      [
        new THREE.Vector3(0.45, 0.55, 2.75),
        new THREE.Vector3(0.56, 2.15, 2.1),
        new THREE.Vector3(0.62, 3.6, 1.35),
        new THREE.Vector3(0.58, 4.75, 0.65),
      ],
      28,
      302,
      leafGeo,
      vineStemMat,
      ivyPalette,
    ),
  );

  // Ornate terracotta pots flanking the stair entrance & lower VFS Vault facade
  for (const [px, pz, ps, seed] of [
    [-1.62, 3.02, 1.05, 501],
    [0.85, 3.02, 0.96, 502],
    [2.68, 2.76, 1.08, 503],
    [3.22, 2.86, 0.92, 504],
  ] as const) {
    const pot = buildTerracottaPot(ps, leafGeo, flowerGeo, seed);
    pot.position.set(px, 0.14, pz);
    stairsGroup.add(pot);
  }

  // Exposed 1.0m stone cellar/basement foundation wall + glowing window under 4.6m Library Hall (y = 0.0 .. 1.0)
  const cellarBase = new THREE.Mesh(roundedBox(5.25, 1.0, 0.44, 0.03, 1), stoneMat);
  cellarBase.position.set(-3.85, 0.5, 2.02);
  stairsGroup.add(cellarBase);
  const cellarWin = buildArchedWindow(
    0.84,
    0.72,
    state.shutterColor,
    '#7c593e',
    textures.windowGlow,
    windowMaterials,
    leafGeo,
    flowerGeo,
    false,
    false,
  );
  cellarWin.position.set(-3.6, 0.18, 2.26);
  stairsGroup.add(cellarWin);

  // Cute stacked storybook volumes resting on the bottom-left stair post ledge
  const stackCols = ['#b56c69', '#819b6b', '#d1a85e'];
  stackCols.forEach((col, i) => {
    const bk = new THREE.Mesh(
      roundedBox(0.36 - i * 0.04, 0.075, 0.26 - i * 0.02, 0.015, 1),
      matStd(col, { roughness: 0.78 }),
    );
    bk.position.set(-1.16, 1.35 + i * 0.075, 2.92);
    bk.rotation.y = (i - 1) * 0.22;
    stairsGroup.add(bk);
  });

  // Wooden rain barrel & curved copper downspout beside the enlarged Parlor corner
  const barrel = new THREE.Group();
  barrel.position.set(5.65, 0.18, 0.15);
  const barrelPts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.24, 0),
    new THREE.Vector2(0.29, 0.34),
    new THREE.Vector2(0.25, 0.66),
    new THREE.Vector2(0, 0.66),
  ];
  barrel.add(new THREE.Mesh(new THREE.LatheGeometry(barrelPts, 20), timberMat));
  for (const hy of [0.14, 0.52]) {
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.275, 0.018, 8, 24), matStd('#45403c', { roughness: 0.4, metalness: 0.78 }));
    hoop.rotation.x = Math.PI / 2;
    hoop.position.y = hy;
    barrel.add(hoop);
  }
  const waterTop = new THREE.Mesh(
    new THREE.CircleGeometry(0.22, 18),
    new THREE.MeshPhysicalMaterial({ color: '#7ea2ad', roughness: 0.08, clearcoat: 1, metalness: 0.15 }),
  );
  waterTop.rotation.x = -Math.PI / 2;
  waterTop.position.y = 0.665;
  barrel.add(waterTop);
  stairsGroup.add(barrel);

  const pipeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(5.85, 4.35, 0.1),
    new THREE.Vector3(5.78, 2.7, 0.12),
    new THREE.Vector3(5.7, 1.15, 0.14),
    new THREE.Vector3(5.65, 0.78, 0.15),
  ]);
  const copperPipe = new THREE.Mesh(
    new THREE.TubeGeometry(pipeCurve, 14, 0.048, 8, false),
    new THREE.MeshPhysicalMaterial({ color: '#a86b4f', roughness: 0.36, metalness: 0.78 }),
  );
  stairsGroup.add(copperPipe);

  markShadows(stairsGroup, true, true);
  floor1Group.add(stairsGroup);

  // =========================================================================
  // 4. BENDED BELL-CAST SCALLOPED ROOFS (IMAGE 2) & PARLOR PATCHWORK GABLE (IMAGE 3)
  // =========================================================================
  const ridgeX = -0.35;
  const ridgeY = 13.0;
  const ridgeZ = -0.35;
  const mainSpanX = 4.55; // horizontal reach from ridge out past Atelier walls (±3.70)
  const mainRiseY = 3.45; // drops from y=13.00 down to eave tip y=9.55 (overhanging wall top 9.75)
  const mainLenZ = 5.9;
  const mainSag = 0.36; // graceful concave bell-cast sway curve matching Image 2!

  // Main upper Atelier left & right bell-cast roof slopes anchored at the EXACT SAME ridge line
  const mainLeftSlope = buildBellCastRoofSlope({
    spanX: mainSpanX,
    riseY: mainRiseY,
    lengthZ: mainLenZ,
    sag: mainSag,
    baseColor: state.roofColor,
    tileGeo: shingleGeo,
    underlayMat: roofUnderlayMat,
    bargeMat: timberMat,
    withFrontBarge: true,
    withBackBarge: true,
    seed: 1001,
  });
  mainLeftSlope.position.set(ridgeX, ridgeY, ridgeZ);
  mainLeftSlope.rotation.set(0, Math.PI, 0);
  roofGroup.add(mainLeftSlope);

  const mainRightSlope = buildBellCastRoofSlope({
    spanX: mainSpanX,
    riseY: mainRiseY,
    lengthZ: mainLenZ,
    sag: mainSag,
    baseColor: state.roofColor,
    tileGeo: shingleGeo,
    underlayMat: roofUnderlayMat,
    bargeMat: timberMat,
    withFrontBarge: true,
    withBackBarge: true,
    seed: 1002,
  });
  mainRightSlope.position.set(ridgeX, ridgeY, ridgeZ);
  roofGroup.add(mainRightSlope);

  // Plump half-round curved terracotta ridge cap tiles running flush along the exact peak
  const ridgeCapCount = isMobileTier ? 7 : 13;
  const ridgeCapGeo = new THREE.CylinderGeometry(0.27, 0.28, 0.5, 18, 1, false, 0, Math.PI);
  for (let i = 0; i < ridgeCapCount; i++) {
    const cap = new THREE.Mesh(
      ridgeCapGeo,
      matStd(jitterColor(state.roofColor, rand, 0.04).getStyle(), { roughness: 0.72 }),
    );
    cap.rotation.x = Math.PI / 2;
    cap.rotation.z = Math.PI / 2;
    cap.position.set(ridgeX, ridgeY + 0.04, ridgeZ - mainLenZ / 2 + 0.26 + i * 0.45);
    roofGroup.add(cap);
  }

  // Timber ridge beam seated directly beneath the ridge caps and meeting the king-post truss
  const ridge = new THREE.Mesh(roundedBox(0.36, 0.36, mainLenZ + 0.25, 0.04, 1), timberMat);
  ridge.position.set(ridgeX, ridgeY - 0.14, ridgeZ);
  roofGroup.add(ridge);

  // Carved rafter tails under right & left eaves
  const rightEavePt = sampleBellCastRoof(0.92, mainSpanX, mainRiseY, mainSag);
  for (let r = 0; r < (isMobileTier ? 4 : 8); r++) {
    const rz = ridgeZ - mainLenZ / 2 + 0.45 + r * 0.72;
    for (const s of [-1, 1]) {
      const tail = new THREE.Mesh(roundedBox(0.68, 0.15, 0.13, 0.025, 1), darkTimberMat);
      tail.position.set(ridgeX + s * rightEavePt.x, ridgeY + rightEavePt.y - 0.2, rz);
      tail.rotation.z = -s * rightEavePt.angle;
      roofGroup.add(tail);
    }
  }

  // Dormer window poking out of right pink bell-cast roof slope
  const dormer = new THREE.Group();
  dormer.position.set(ridgeX + 2.35, ridgeY - 1.32, 0.72);
  const dBody = new THREE.Mesh(roundedBox(1.28, 1.32, 1.38, 0.035, 1), extWallMat);
  dormer.add(dBody);
  const dRoofL = buildBellCastRoofSlope({
    spanX: 0.92,
    riseY: 0.72,
    lengthZ: 1.58,
    sag: 0.28,
    baseColor: state.roofColor,
    tileGeo: shingleGeo,
    underlayMat: roofUnderlayMat,
    seed: 1009,
    shingleWidth: 0.38,
    rowStep: 0.32,
  });
  dRoofL.position.set(0, 1.05, 0);
  dRoofL.rotation.set(0, Math.PI, 0);
  dormer.add(dRoofL);
  const dRoofR = buildBellCastRoofSlope({
    spanX: 0.92,
    riseY: 0.72,
    lengthZ: 1.58,
    sag: 0.28,
    baseColor: state.roofColor,
    tileGeo: shingleGeo,
    underlayMat: roofUnderlayMat,
    seed: 1010,
    shingleWidth: 0.38,
    rowStep: 0.32,
  });
  dRoofR.position.set(0, 1.05, 0);
  dormer.add(dRoofR);
  const dWin = buildArchedWindow(
    0.5,
    0.72,
    state.shutterColor,
    '#8d6445',
    textures.windowGlow,
    windowMaterials,
    leafGeo,
    flowerGeo,
    false,
    false,
  );
  dWin.position.set(0, -0.24, 0.7);
  dormer.add(dWin);
  roofGroup.add(dormer);

  // Back-left scalloped rose gable dormer peeking behind Atelier left slope WITH sage drip-edge starter course (Image 2!)
  const rearDormer = new THREE.Group();
  rearDormer.position.set(ridgeX - 2.65, ridgeY - 1.55, -1.65);
  const rdBody = new THREE.Mesh(roundedBox(1.55, 1.48, 1.68, 0.035, 1), extWallMat);
  rearDormer.add(rdBody);
  // Subtle rounded sage-green plaster eaves trim
  const rdRoofL = buildBellCastRoofSlope({
    spanX: 1.15,
    riseY: 0.98,
    lengthZ: 1.9,
    sag: 0.32,
    baseColor: state.roofColor,
    starterCourseColor: state.roofAccentColor,
    tileGeo: shingleGeo,
    underlayMat: roofUnderlayMat,
    seed: 1111,
    shingleWidth: 0.4,
    rowStep: 0.34,
  });
  rdRoofL.position.set(0, 1.24, 0);
  rdRoofL.rotation.set(0, Math.PI, 0);
  rearDormer.add(rdRoofL);
  const rdRoofR = buildBellCastRoofSlope({
    spanX: 1.15,
    riseY: 0.98,
    lengthZ: 1.9,
    sag: 0.32,
    baseColor: state.roofColor,
    starterCourseColor: state.roofAccentColor,
    tileGeo: shingleGeo,
    underlayMat: roofUnderlayMat,
    seed: 1112,
    shingleWidth: 0.4,
    rowStep: 0.34,
  });
  rdRoofR.position.set(0, 1.24, 0);
  rearDormer.add(rdRoofR);
  const rdRidgeCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.18, 1.92, 16, 1, false, 0, Math.PI),
    matStd(state.roofColor, { roughness: 0.72 }),
  );
  rdRidgeCap.rotation.x = Math.PI / 2;
  rdRidgeCap.rotation.z = Math.PI / 2;
  rdRidgeCap.position.set(0, 1.28, 0);
  rearDormer.add(rdRidgeCap);
  const rdWin = buildArchedWindow(
    0.48,
    0.66,
    state.shutterColor,
    '#8d6445',
    textures.windowGlow,
    windowMaterials,
    leafGeo,
    flowerGeo,
    false,
    false,
  );
  rdWin.position.set(0, -0.22, 0.85);
  rearDormer.add(rdWin);
  roofGroup.add(rearDormer);

  // Brick-by-brick Chimney Stack with flared stone cap & dual clay chimney pots
  const chimney = new THREE.Group();
  chimney.position.set(ridgeX + 2.45, ridgeY + 0.08, ridgeZ - 1.55);
  const cCore = new THREE.Mesh(
    roundedBox(0.92, 2.38, 0.92, 0.02, 1),
    matStd('#7d6c5d', { roughness: 0.98 }),
  );
  chimney.add(cCore);

  const brickGeo = roundedBox(0.3, 0.145, 0.12, 0.022, 1);
  const brickMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9 });
  const brickPalette = ['#b88369', '#a9745d', '#c39178', '#9c6a54'];
  const brickRows = 13;
  const brickInst = new THREE.InstancedMesh(brickGeo, brickMat, brickRows * 12);
  let bIdx = 0;
  for (let row = 0; row < brickRows; row++) {
    const by = -1.04 + row * 0.175;
    const stag = (row % 2) * 0.08;
    for (let face = 0; face < 4; face++) {
      for (let col = 0; col < 3; col++) {
        if (bIdx >= brickRows * 12) break;
        const off = -0.3 + col * 0.3 + (col === 1 ? stag * 0.5 : 0);
        if (face === 0) {
          dummy.position.set(off, by, 0.47);
          dummy.rotation.set(0, 0, 0);
        } else if (face === 1) {
          dummy.position.set(off, by, -0.47);
          dummy.rotation.set(0, Math.PI, 0);
        } else if (face === 2) {
          dummy.position.set(0.47, by, off);
          dummy.rotation.set(0, Math.PI / 2, 0);
        } else {
          dummy.position.set(-0.47, by, off);
          dummy.rotation.set(0, -Math.PI / 2, 0);
        }
        dummy.scale.set(0.95 + rand() * 0.1, 0.95 + rand() * 0.08, 1);
        dummy.updateMatrix();
        brickInst.setMatrixAt(bIdx, dummy.matrix);
        brickInst.setColorAt(
          bIdx,
          jitterColor(brickPalette[Math.floor(rand() * brickPalette.length)], rand, 0.05),
        );
        bIdx++;
      }
    }
  }
  brickInst.count = bIdx;
  brickInst.instanceMatrix.needsUpdate = true;
  if (brickInst.instanceColor) brickInst.instanceColor.needsUpdate = true;
  brickInst.computeBoundingSphere();
  brickInst.castShadow = true;
  brickInst.receiveShadow = true;
  chimney.add(brickInst);

  const cCap = new THREE.Mesh(roundedBox(1.28, 0.24, 1.28, 0.04, 1), matStd('#9f715a', { roughness: 0.88 }));
  cCap.position.y = 1.26;
  chimney.add(cCap);
  for (const px of [-0.26, 0.26]) {
    const potPts = [
      new THREE.Vector2(0.11, 0),
      new THREE.Vector2(0.13, 0.25),
      new THREE.Vector2(0.16, 0.34),
      new THREE.Vector2(0.12, 0.36),
    ];
    const cPot = new THREE.Mesh(new THREE.LatheGeometry(potPts, 18), matStd('#b3745b', { roughness: 0.84 }));
    cPot.position.set(px, 1.38, 0);
    chimney.add(cPot);
  }
  roofGroup.add(chimney);

  // Softer multi-puff billowing white smoke
  const smokeMatBase = matStd('#f8f3eb', {
    roughness: 0.98,
    transparent: true,
    opacity: 0.5,
  });
  for (let i = 0; i < 8; i++) {
    const sm = new THREE.Mesh(
      new THREE.SphereGeometry(0.28 + i * 0.05, 10, 8),
      smokeMatBase.clone(),
    );
    // F-08: transparent smoke never casts shadows and must not write depth
    // (avoids transparency sorting/overdraw artifacts).
    sm.castShadow = false;
    (sm.material as THREE.MeshStandardMaterial).depthWrite = false;
    const basePos = new THREE.Vector3(ridgeX + 2.45, ridgeY + 1.85, ridgeZ - 1.55);
    sm.position.copy(basePos);
    roofGroup.add(sm);
    smokePuffs.push({
      mesh: sm,
      offset: i / 8,
      speed: 0.2 + (i % 3) * 0.04,
      basePos,
    });
  }

  // Lower-left gently bended bell-cast shed roof over enlarged Library Hall (cx: -3.85, w: 5.2, d: 4.8)
  const leftRoof = buildBellCastRoofSlope({
    spanX: 3.15,
    riseY: 1.05,
    lengthZ: 5.3,
    sag: 0.34,
    baseColor: state.roofColor,
    accentColor: state.roofAccentColor,
    patchMode: 'left_sage',
    tileGeo: shingleGeo,
    underlayMat: roofUnderlayMat,
    bargeMat: timberMat,
    withFrontBarge: true,
    seed: 2001,
  });
  leftRoof.position.set(-4.05, 6.13, -0.35);
  leftRoof.rotation.set(0, Math.PI, 0);
  floor1Group.add(leftRoof);

  // Cozy Parlor front-right bell-cast roof with SQUARE sage/rose/ochre patchwork tiles
  // and 2-column dusty-rose front gable rake — joined to a projecting arched dusty-rose cross-gable wing!
  const parlorRightRoof = buildBellCastRoofSlope({
    spanX: 2.9,
    riseY: 1.34,
    lengthZ: 5.15,
    sag: 0.24,
    baseColor: state.roofColor,
    accentColor: state.roofAccentColor,
    patchMode: 'parlor_patchwork',
    tileGeo: rectTileGeo,
    edgeScallopGeo: shingleGeo,
    underlayMat: roofAccentUnderlayMat,
    bargeMat: timberMat,
    withFrontBarge: true,
    withBackBarge: true,
    shingleWidth: 0.54,
    rowStep: 0.45,
    seed: 2002,
  });
  parlorRightRoof.position.set(3.32, 6.78, -0.3);
  floor1Group.add(parlorRightRoof);

  const parlorRidgeBeam = new THREE.Mesh(roundedBox(0.32, 0.3, 5.2, 0.04, 1), timberMat);
  parlorRidgeBeam.position.set(3.32, 6.7, -0.3);
  floor1Group.add(parlorRidgeBeam);

  // Projecting arched CROSS-GABLE WING right over the overhanging lavender gable window!
  const crossGable = new THREE.Group();
  const cgZ = -0.38;
  crossGable.position.set(5.45, 5.66, cgZ);
  // Lavender plastered arched gable tympanum wall meeting the side window box below
  const cgShape = new THREE.Shape();
  cgShape.moveTo(-1.26, -0.22);
  cgShape.lineTo(1.26, -0.22);
  cgShape.quadraticCurveTo(0.86, 0.62, 0, 0.92);
  cgShape.quadraticCurveTo(-0.86, 0.62, -1.26, -0.22);
  const cgTymp = new THREE.Mesh(
    new THREE.ExtrudeGeometry(cgShape, { depth: 1.05, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03 }),
    extWallMat,
  );
  cgTymp.rotation.y = Math.PI / 2;
  cgTymp.position.set(-0.34, 0, 0);
  crossGable.add(cgTymp);

  // Curved carved wooden bargeboard arch framing the gable opening
  const bargePts = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.76, -0.24, -1.36),
    new THREE.Vector3(0.76, 0.44, -0.78),
    new THREE.Vector3(0.76, 0.94, 0),
    new THREE.Vector3(0.76, 0.44, 0.78),
    new THREE.Vector3(0.76, -0.24, 1.36),
  ]);
  crossGable.add(new THREE.Mesh(new THREE.TubeGeometry(bargePts, 18, 0.105, 8, false), timberMat));

  // Dusty-rose curved cross-gable roof wings (front & back cheek slopes with overlapping rectangular tiles)
  const cgSlopeFront = buildBellCastRoofSlope({
    spanX: 1.56,
    riseY: 1.12,
    lengthZ: 1.65,
    sag: 0.22,
    baseColor: state.roofColor,
    accentColor: state.roofColor,
    patchMode: 'none',
    tileGeo: rectTileGeo,
    underlayMat: roofUnderlayMat,
    bargeMat: timberMat,
    withFrontBarge: true,
    shingleWidth: 0.44,
    rowStep: 0.36,
    seed: 2010,
  });
  cgSlopeFront.rotation.y = -Math.PI / 2;
  cgSlopeFront.position.set(0.18, 0.96, 0);
  crossGable.add(cgSlopeFront);

  const cgSlopeBack = buildBellCastRoofSlope({
    spanX: 1.56,
    riseY: 1.12,
    lengthZ: 1.65,
    sag: 0.22,
    baseColor: state.roofColor,
    accentColor: state.roofColor,
    patchMode: 'none',
    tileGeo: rectTileGeo,
    underlayMat: roofUnderlayMat,
    bargeMat: timberMat,
    withBackBarge: true,
    shingleWidth: 0.44,
    rowStep: 0.36,
    seed: 2011,
  });
  cgSlopeBack.rotation.y = Math.PI / 2;
  cgSlopeBack.position.set(0.18, 0.96, 0);
  crossGable.add(cgSlopeBack);

  // Plump rounded dusty-rose ridge cap spanning the cross-gable peak
  const cgRidgeCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.16, 1.72, 16),
    matStd(state.roofColor, { roughness: 0.72 }),
  );
  cgRidgeCap.rotation.z = Math.PI / 2;
  cgRidgeCap.position.set(0.18, 1.0, 0);
  crossGable.add(cgRidgeCap);

  floor1Group.add(crossGable);

  // Parlor corner climbing ivy vine draping down the taller right corner
  floor1Group.add(
    createIvyVine(
      [
        new THREE.Vector3(5.6, 0.85, 1.95),
        new THREE.Vector3(5.68, 2.35, 2.02),
        new THREE.Vector3(5.52, 3.85, 2.04),
        new THREE.Vector3(5.05, 4.85, 2.02),
      ],
      26,
      305,
      leafGeo,
      vineStemMat,
      ivyPalette,
    ),
  );

  markShadows(roofGroup, true, true);
  // F-08: shingle instances sit on the solid curved decks they overlay —
  // casting shadows from them costs a shadow pass per roof for no visual
  // gain. Decks, chimney and other solid roof pieces keep casting.
  roofGroup.traverse((o) => {
    const inst = o as THREE.InstancedMesh;
    if (inst.isInstancedMesh) inst.castShadow = false;
  });

  // Floor 3 Sky Observatory conical shingled dome when enabled
  if (state.enableFloor3) {
    const obsRoom = state.rooms.find((r) => r.id === 'observatory');
    if (obsRoom) {
      const obsRoof = buildConicalShingledRoof(
        3.62,
        2.15,
        state.roofAccentColor,
        state.roofColor,
        shingleGeo,
        roofAccentUnderlayMat,
        9090,
        isMobileTier ? 4 : 6,
      );
      obsRoof.position.set(
        obsRoom.bounds.cx,
        obsRoom.bounds.cy + obsRoom.bounds.height - 0.04,
        obsRoom.bounds.cz,
      );
      floor3Group.add(obsRoof);
    }
  }

  // =========================================================================
  // 5. PLACE ALL CUSTOMIZABLE 3D FURNITURE ITEMS IN THEIR ROOMS
  // =========================================================================
  const roomMap = new Map(state.rooms.map((r) => [r.id, r]));
  const addItemMesh = (item: RoomItem) => {
    const room = roomMap.get(item.roomId);
    if (!room || room.hidden) return;
    const itemGroup = buildFurnitureItem(item, textures.contactShadow);
    itemGroup.position.set(
      room.bounds.cx + item.x,
      room.bounds.cy + item.y,
      room.bounds.cz + item.z,
    );
    if (isMobileTier) {
      itemGroup.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(itemGroup);
      if (!bounds.isEmpty()) {
        const size = bounds.getSize(new THREE.Vector3());
        const center = itemGroup.worldToLocal(bounds.getCenter(new THREE.Vector3()));
        const hitProxy = new THREE.Mesh(
          new THREE.BoxGeometry(
            Math.max(0.32, size.x + 0.08),
            Math.max(0.42, size.y + 0.08),
            Math.max(0.32, size.z + 0.08),
          ),
          new THREE.MeshBasicMaterial({ visible: false }),
        );
        hitProxy.name = 'mobile-item-hit-proxy';
        hitProxy.position.copy(center);
        hitProxy.userData = { kind: 'item', itemId: item.id, roomId: item.roomId };
        itemGroup.add(hitProxy);
      }
    }
    itemGroup.traverse((c) => {
      c.userData = { ...c.userData, kind: 'item', itemId: item.id, roomId: item.roomId };
    });
    const targetFloor =
      room.floor === 3
        ? floor3Group
        : room.floor === 2
          ? floor2Group
          : floor1Group;
    targetFloor.add(itemGroup);
    itemGroups.set(item.id, itemGroup);
  };

  for (const item of state.items) {
    addItemMesh(item);
  }

  // =========================================================================
  // 6. SELECTION & ACTIVE-ROOM INDICATOR RINGS
  // =========================================================================
  const selectionRing = new THREE.Mesh(
    new THREE.RingGeometry(0.62, 0.76, 48),
    new THREE.MeshBasicMaterial({
      color: '#d9a441',
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.visible = false;
  root.add(selectionRing);

  const activeRoomRing = new THREE.Mesh(
    new THREE.RingGeometry(0.85, 0.96, 48),
    new THREE.MeshBasicMaterial({
      color: '#7da187',
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  activeRoomRing.rotation.x = -Math.PI / 2;
  activeRoomRing.visible = false;
  root.add(activeRoomRing);

  // =========================================================================
  // 7. STATIC BATCHING (F-08): collapse same-material meshes per floor /
  // roof / garden and per furniture item so the default scene fits the
  // §5.1 draw-call budget. Animated handles (smoke, rings), instanced
  // scatter, invisible raycast targets, and item raycast userData survive.
  // =========================================================================
  const dynamicMeshes = new Set<THREE.Object3D>([
    selectionRing,
    activeRoomRing,
    ...smokePuffs.map((p) => p.mesh),
  ]);
  const skipStructural = (mesh: THREE.Mesh) =>
    dynamicMeshes.has(mesh) ||
    mesh.userData?.roomId !== undefined ||
    mesh.userData?.itemId !== undefined;
  if (isMobileTier) {
    // Measurements at 360×800 coarse-pointer showed the full-detail scene
    // exceeded the mobile triangle and draw-call budgets. Keep the manor
    // silhouette, but lower tessellation/scatter and trim the smallest props.
    applyMobileGeometryLod(root, 0.5);
    for (const itemGroup of itemGroups.values()) {
      itemGroup.traverse((obj) => {
        if (obj.name === 'item-contact-shadow') obj.visible = false;
      });
      trimToTriangleBudget(itemGroup, 700, (mesh) => mesh.name === 'mobile-item-hit-proxy');
    }
    trimToTriangleBudget(
      floor1Group,
      9_000,
      (mesh) => mesh.userData?.itemId !== undefined,
    );
    trimToTriangleBudget(
      floor2Group,
      4_500,
      (mesh) => mesh.userData?.itemId !== undefined,
    );
    trimToTriangleBudget(
      floor3Group,
      2_500,
      (mesh) => mesh.userData?.itemId !== undefined,
    );
    trimToTriangleBudget(roofGroup, 5_000, (mesh) => dynamicMeshes.has(mesh));
    trimToTriangleBudget(gardenGroup, 7_000);

    const liveWindowMaterials = new Map<THREE.Material, THREE.Material>();
    const mobileGroups = [floor1Group, floor2Group, floor3Group, roofGroup, gardenGroup];
    for (const itemGroup of itemGroups.values()) {
      const replacements = mergeMobileStaticByMaterial(itemGroup, {
        flattenEmissive: true,
        stamp: {
          kind: 'item',
          itemId: itemGroup.userData.itemId,
          roomId: itemGroup.userData.roomId,
          itemType: itemGroup.userData.itemType,
        },
      });
      replacements.forEach((replacement, source) => liveWindowMaterials.set(source, replacement));
    }
    for (const group of mobileGroups) {
      const replacements = mergeMobileStaticByMaterial(group, { skip: skipStructural });
      replacements.forEach((replacement, source) => liveWindowMaterials.set(source, replacement));
    }
    for (let i = 0; i < windowMaterials.length; i++) {
      windowMaterials[i] = liveWindowMaterials.get(windowMaterials[i]) as THREE.MeshStandardMaterial ?? windowMaterials[i];
    }
  } else {
    for (const grp of [floor1Group, floor2Group, floor3Group, roofGroup, gardenGroup]) {
      mergeStaticByMaterial(grp, { skip: skipStructural });
    }
    for (const itemGroup of itemGroups.values()) {
      mergeStaticByMaterial(itemGroup, {
        stamp: {
          kind: 'item',
          itemId: itemGroup.userData.itemId,
          roomId: itemGroup.userData.roomId,
          itemType: itemGroup.userData.itemType,
        },
      });
    }
  }

  return {
    root,
    floor1Group,
    floor2Group,
    floor3Group,
    roofGroup,
    roomHitTargets,
    itemGroups,
    roomGlowLights,
    windowMaterials,
    smokePuffs,
    selectionRing,
    activeRoomRing,
    updateAtmosphere: (elapsed: number) => {
      for (const puff of smokePuffs) {
        const t = (elapsed * puff.speed + puff.offset) % 1;
        puff.mesh.position.set(
          puff.basePos.x + Math.sin(t * 5 + puff.offset * 6) * 0.25 + t * 0.9,
          puff.basePos.y + t * 2.7,
          puff.basePos.z + Math.cos(t * 4) * 0.18 - t * 0.3,
        );
        const s = 0.65 + t * 1.5;
        puff.mesh.scale.setScalar(s);
        const mat = puff.mesh.material as THREE.MeshStandardMaterial;
        mat.opacity = Math.sin(t * Math.PI) * 0.45;
      }

      let idx = 0;
      roomGlowLights.forEach((light) => {
        const base = light.userData.baseIntensity ?? light.intensity;
        light.userData.baseIntensity = base;
        light.intensity = base + Math.sin(elapsed * 2.4 + idx * 1.7) * 0.18;
        idx++;
      });

      if (selectionRing.visible) {
        selectionRing.rotation.z = elapsed * 0.6;
      }
      if (activeRoomRing.visible) {
        activeRoomRing.rotation.z = -elapsed * 0.3;
      }
    },
    dispose: () => {
      const disposedGeos = new Set<THREE.BufferGeometry>();
      const disposedMats = new Set<THREE.Material>();
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry && !mesh.userData?.sharedGeo && !disposedGeos.has(mesh.geometry)) {
          disposedGeos.add(mesh.geometry);
          mesh.geometry.dispose();
        }
        if (mesh.material) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            if (!disposedMats.has(m)) {
              disposedMats.add(m);
              m.dispose();
            }
          }
        }
        // Materials parked on userData (created by furniture builders but
        // unused by this item's type) never appear on a mesh — dispose them
        // here or they leak on every rebuild (F-07).
        const parked = obj.userData?.materials as THREE.Material[] | undefined;
        if (Array.isArray(parked)) {
          for (const m of parked) {
            if (!disposedMats.has(m)) {
              disposedMats.add(m);
              m.dispose();
            }
          }
        }
        // Instance buffers are not geometry: InstancedMesh.dispose() releases
        // instanceMatrix/instanceColor without touching shared geometry (F-07).
        const inst = obj as THREE.InstancedMesh;
        if (inst.isInstancedMesh) inst.dispose();
      });
      // The smoke base template is cloned per puff and never added to the
      // scene, so the traverse above can never reach it (F-07).
      smokeMatBase.dispose();
    },
  };
}

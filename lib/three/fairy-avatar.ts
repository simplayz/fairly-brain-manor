import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeMobileStaticByMaterial, mergeStaticByMaterial } from './batching';
import { applyMobileGeometryLod, countObjectTriangles, trimToTriangleBudget } from './mobile-lod';
import { dampFactor } from './math-helpers';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FairyCustomization, FairyExpression } from '../types';

export interface FairyAvatarRig {
  root: THREE.Group;
  modelContainer: THREE.Group;
  hitProxy: THREE.Mesh;
  leftWing: THREE.Group;
  rightWing: THREE.Group;
  wandGlow: THREE.Mesh | null;
  sparklePoints: THREE.Points;
  sparkleBase: Float32Array;
  haloRing: THREE.Mesh;
  crownRing: THREE.Mesh | null;
  curiousBadge: THREE.Group;
  isCustomGlb: boolean;
  update: (
    elapsed: number,
    speed: number,
    hoverSpeed: number,
    showTrail: boolean,
    expression?: FairyExpression,
    isHovered?: boolean,
    /** Frame delta (F-12): damping is `1 - exp(-k · dt)` so it no longer depends on frame rate. */
    dt?: number,
  ) => void;
  dispose: () => void;
}

/**
 * F-12: while a .glb export snapshots the rig, `update()` must not write
 * live bob/tilt/flap transforms over the rest pose being serialized.
 */
let glbExportInProgress = false;

/**
 * Builds a cute glowing 3D beveled-voxel '?' badge shown beside the fairy during HITL curiosity.
 */
function buildCuriousBadge(unit: number, accentColor: string): THREE.Group {
  const g = new THREE.Group();
  g.name = 'fairy-curious-badge';
  const qCoords: Array<[number, number, number]> = [
    [-0.9, 3.6, 0], [0, 4.3, 0], [0.9, 3.6, 0],
    [0.9, 2.7, 0], [0.15, 2.0, 0], [0, 1.3, 0],
    [0, 0.0, 0],
  ];
  addBeveledVoxelRun(g, qCoords, unit * 1.15, '#ffe082', {
    emissive: accentColor || '#ffbf47',
    emissiveIntensity: 1.45,
    roughness: 0.16,
    metalness: 0.2,
    clearcoat: 1,
    sizeScale: 0.92,
  });
  g.visible = false;
  return g;
}

/**
 * Adds an instanced shell of low-poly pixel cubes for the fairy's tactile,
 * voxel-style silhouette and trim.
 */
function addBeveledVoxelRun(
  target: THREE.Group,
  coords: Array<[number, number, number]>,
  unit: number,
  color: string,
  opts: {
    roughness?: number;
    metalness?: number;
    emissive?: string;
    emissiveIntensity?: number;
    clearcoat?: number;
    bevelScale?: number;
    sizeScale?: number;
    jitterTint?: boolean;
    voxelRole?: 'core' | 'accent';
  } = {},
) {
  if (coords.length === 0) return;
  // F-08: cull interior voxels — any cube whose six neighbours exist in
  // this run is fully enclosed and never visible (the solid head alone was
  // 116+ voxels ≈ 35k tris). Coordinates share an exact ±1 lattice, so the
  // string keys match reliably; non-lattice runs simply don't cull.
  const coordKeys = new Set(coords.map(([x, y, z]) => `${x}|${y}|${z}`));
  const shell = coords.filter(
    ([x, y, z]) =>
      !coordKeys.has(`${x + 1}|${y}|${z}`) ||
      !coordKeys.has(`${x - 1}|${y}|${z}`) ||
      !coordKeys.has(`${x}|${y + 1}|${z}`) ||
      !coordKeys.has(`${x}|${y - 1}|${z}`) ||
      !coordKeys.has(`${x}|${y}|${z + 1}`) ||
      !coordKeys.has(`${x}|${y}|${z - 1}`),
  );
  const list = shell.length > 0 ? shell : coords;
  const s = unit * (opts.sizeScale ?? 0.985);
  // Plain unit cubes (12 tris) instead of ~150-300-tri beveled boxes: the
  // shell-only voxel run plus this cut takes the fairy from 143k to well
  // under the §5.1 hero-avatar budget while keeping the pixel-bot look (F-08).
  const geo = new THREE.BoxGeometry(s, s, s);
  // Matte runs use plain MeshStandardMaterial — clearcoat is a per-run
  // opt-in (F-08): the old clearcoat:0.12 default forced the expensive
  // physical shader onto every voxel run.
  const mat: THREE.Material =
    opts.clearcoat !== undefined && opts.clearcoat > 0
      ? new THREE.MeshPhysicalMaterial({
          color: opts.jitterTint ? '#ffffff' : color,
          roughness: opts.roughness ?? 0.56,
          metalness: opts.metalness ?? 0.08,
          clearcoat: opts.clearcoat,
          clearcoatRoughness: 0.35,
          ...(opts.emissive
            ? { emissive: new THREE.Color(opts.emissive), emissiveIntensity: opts.emissiveIntensity ?? 0.6 }
            : {}),
        })
      : new THREE.MeshStandardMaterial({
          color: opts.jitterTint ? '#ffffff' : color,
          roughness: opts.roughness ?? 0.56,
          metalness: opts.metalness ?? 0.08,
          ...(opts.emissive
            ? { emissive: new THREE.Color(opts.emissive), emissiveIntensity: opts.emissiveIntensity ?? 0.6 }
            : {}),
        });

  const inst = new THREE.InstancedMesh(geo, mat, list.length);
  inst.userData.fairyVoxelRun = true;
  inst.userData.fairyVoxelPart = target.name;
  inst.userData.fairyVoxelRole = opts.voxelRole ?? 'core';
  inst.userData.fairyVoxelOriginalCount = list.length;
  inst.castShadow = true;
  inst.receiveShadow = true;
  const dummy = new THREE.Object3D();
  const baseCol = new THREE.Color(color);
  const c = new THREE.Color();

  list.forEach(([x, y, z], idx) => {
    dummy.position.set(x * unit, y * unit, z * unit);
    dummy.updateMatrix();
    inst.setMatrixAt(idx, dummy.matrix);
    if (opts.jitterTint) {
      c.copy(baseCol);
      const shift = (((idx * 37) % 11) - 5) * 0.012;
      c.offsetHSL(0, 0, shift);
      inst.setColorAt(idx, c);
    }
  });
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.computeBoundingSphere();
  target.add(inst);
}

/** Texture slots a material may hold — released on rig teardown (F-07). */
const MATERIAL_TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
  'bumpMap',
  'displacementMap',
  'specularMap',
  'lightMap',
  'envMap',
] as const;

/**
 * Shared teardown for every fairy rig (F-07): geometry, materials,
 * `InstancedMesh` instance buffers (a plain material/geometry dispose never
 * releases those), and — for custom GLBs — every texture their materials
 * reference, which `material.dispose()` alone leaves allocated on the GPU.
 */
function disposeRigResources(root: THREE.Object3D, disposeTextures = false): void {
  const disposedTex = new Set<THREE.Texture>();
  root.traverse((obj) => {
    const inst = obj as THREE.InstancedMesh;
    if (inst.isInstancedMesh) inst.dispose();
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (disposeTextures) {
          for (const slot of MATERIAL_TEXTURE_SLOTS) {
            const tex = (m as unknown as Record<string, THREE.Texture | null>)[slot];
            if (tex && tex.isTexture && !disposedTex.has(tex)) {
              disposedTex.add(tex);
              tex.dispose();
            }
          }
        }
        m.dispose();
      }
    }
  });
}

/**
 * Builds an intricately sculpted beveled pixel-fairy bot using hundreds of high-poly
 * RoundedBoxGeometry micro-voxels, double-layered iridescent wings, expressive catchlight eyes,
 * petal skirt, lantern satchel, orbiting rune crown, and detailed star/crystal wand.
 */
export function buildVoxelFairyRig(
  config: FairyCustomization,
  options: { tier?: 'desktop' | 'mobile' | 'software' } = {},
): FairyAvatarRig {
  const isSoftwareTier = options.tier === 'software';
  const isMobileTier = options.tier === 'mobile' || isSoftwareTier;
  const root = new THREE.Group();
  root.name = 'fairy-avatar-root';
  const modelContainer = new THREE.Group();
  modelContainer.name = 'pixel-fairy-model';
  root.add(modelContainer);

  const unit = config.voxelDetail === 'fine' ? 0.056 : 0.072;
  const body = new THREE.Group();
  body.name = 'fairy-voxel-body';
  modelContainer.add(body);

  // 1. Cuffed fairy boots (detailed multi-voxel ankle cuffs + curled toes)
  const boots: Array<[number, number, number]> = [
    [-1.5, 0, 0], [-1.5, 1, 0], [-1.5, 0, 1], [-1.5, 0, 1.8],
    [1.5, 0, 0], [1.5, 1, 0], [1.5, 0, 1], [1.5, 0, 1.8],
    [-1.5, 2, -0.5], [1.5, 2, -0.5],
  ];
  addBeveledVoxelRun(body, boots, unit, '#6c4932', { roughness: 0.62, metalness: 0.08, jitterTint: true });
  // Gold ankle cuffs & buckles
  addBeveledVoxelRun(
    body,
    [[-1.5, 2.1, 0.45], [1.5, 2.1, 0.45], [-2.1, 2.1, 0], [2.1, 2.1, 0]],
    unit,
    config.accentColor,
    { roughness: 0.28, metalness: 0.82, clearcoat: 0.5 },
  );

  // 2. Legs
  const legs: Array<[number, number, number]> = [
    [-1.4, 3, 0], [-1.4, 3.8, 0],
    [1.4, 3, 0], [1.4, 3.8, 0],
  ];
  addBeveledVoxelRun(body, legs, unit, config.skinColor, { roughness: 0.68, metalness: 0.0 });

  // 3. Layered scalloped petal-tunic skirt (dense ring voxel flare!)
  const skirtCoords: Array<[number, number, number]> = [];
  const skirtTips: Array<[number, number, number]> = [];
  for (let x = -3; x <= 3; x++) {
    for (let z = -3; z <= 3; z++) {
      const r = Math.hypot(x, z);
      if (r <= 3.3 && r >= 1.3) {
        skirtCoords.push([x, 4.4, z]);
        if (r > 2.4 && (Math.abs(x) + Math.abs(z)) % 2 === 0) {
          skirtTips.push([x, 3.6, z]);
        }
      }
      if (r <= 2.4) {
        skirtCoords.push([x, 5.4, z]);
      }
    }
  }
  for (let x = -2; x <= 2; x++) {
    for (let z = -1; z <= 1; z++) {
      skirtCoords.push([x, 6.4, z]);
      skirtCoords.push([x, 7.3, z]);
      skirtCoords.push([x, 8.2, z]);
    }
  }
  addBeveledVoxelRun(body, skirtCoords, unit, config.dressColor, {
    roughness: 0.64,
    metalness: 0.04,
    jitterTint: true,
  });
  addBeveledVoxelRun(body, skirtTips, unit, config.accentColor, {
    roughness: 0.36,
    metalness: 0.62,
    clearcoat: 0.4,
    voxelRole: 'accent',
  });

  // 4. Sculpted bodice collar, belt buckle, shoulder petals & back ribbon bow
  const trimCoords: Array<[number, number, number]> = [
    [-2, 6.4, 1.2], [-1, 6.4, 1.4], [0, 6.4, 1.5], [1, 6.4, 1.4], [2, 6.4, 1.2],
    [-2, 6.4, -1.2], [0, 6.4, -1.5], [2, 6.4, -1.2],
    // Collar lace
    [-2, 8.5, 1.0], [-1, 8.6, 1.3], [0, 8.5, 1.4], [1, 8.6, 1.3], [2, 8.5, 1.0],
    // Puff shoulder caps (bot/fairy armor-petal motif)
    [-2.9, 8.3, 0], [-2.9, 7.7, 0.4], [-2.9, 7.7, -0.4],
    [2.9, 8.3, 0], [2.9, 7.7, 0.4], [2.9, 7.7, -0.4],
    // Cute back ribbon bow
    [-1.4, 6.6, -2.1], [1.4, 6.6, -2.1], [0, 6.5, -2.0], [-1.8, 5.8, -2.3], [1.8, 5.8, -2.3],
  ];
  addBeveledVoxelRun(body, trimCoords, unit, config.accentColor, {
    roughness: 0.3,
    metalness: 0.78,
    clearcoat: 0.5,
    voxelRole: 'accent',
  });

  // Tiny glowing heart/core gem on chest (fairy bot indicator!)
  const chestGem = new THREE.Mesh(
    new THREE.OctahedronGeometry(unit * 0.72, 1),
    new THREE.MeshPhysicalMaterial({
      color: config.wingColor,
      emissive: new THREE.Color(config.wingColor),
      emissiveIntensity: 1.55,
      roughness: 0.1,
      metalness: 0.1,
      clearcoat: 1,
    }),
  );
  chestGem.position.set(0, 7.65 * unit, 1.68 * unit);
  body.add(chestGem);

  // 5. Arms (delicate stepped silhouette with wrist cuffs)
  const armCoords: Array<[number, number, number]> = [
    [-3.1, 7.2, 0.2], [-3.2, 6.4, 0.7], [-2.8, 5.6, 1.4],
    [3.1, 7.3, 0.4], [3.3, 6.6, 1.3], [3.2, 6.3, 2.2],
  ];
  addBeveledVoxelRun(body, armCoords, unit, config.skinColor, { roughness: 0.68 });
  // Small glowing messenger satchel slung at left hip (bot archive pack)
  const satchelGeo = new RoundedBoxGeometry(unit * 1.9, unit * 2.1, unit * 1.4, 1, unit * 0.3);
  const satchel = new THREE.Mesh(
    satchelGeo,
    new THREE.MeshStandardMaterial({ color: '#8d5b3a', roughness: 0.62, metalness: 0.12 }),
  );
  satchel.position.set(-2.7 * unit, 5.1 * unit, -0.2 * unit);
  satchel.rotation.z = 0.22;
  body.add(satchel);
  const clasp = new THREE.Mesh(
    new RoundedBoxGeometry(unit * 0.7, unit * 0.7, unit * 0.4, 1, unit * 0.1),
    new THREE.MeshStandardMaterial({
      color: config.accentColor,
      emissive: new THREE.Color('#ffda75'),
      emissiveIntensity: 0.8,
      metalness: 0.85,
      roughness: 0.2,
    }),
  );
  clasp.position.set(-2.85 * unit, 5.2 * unit, 0.55 * unit);
  body.add(clasp);

  // 6. Articulated sculpted voxel head group (pivots cleanly at neck y = 9.0 * unit!)
  const headGroup = new THREE.Group();
  headGroup.name = 'fairy-head-group';
  headGroup.position.set(0, 9.0 * unit, 0);
  body.add(headGroup);

  const neckY = 9.0;
  const headCoords: Array<[number, number, number]> = [];
  for (let x = -2.5; x <= 2.5; x += 1) {
    for (let y = 9.5; y <= 13.5; y += 1) {
      for (let z = -1.5; z <= 1.5; z += 1) {
        if (y === 13.5 && Math.abs(x) >= 2.4 && Math.abs(z) >= 1.4) continue;
        headCoords.push([x, y - neckY, z]);
      }
    }
  }
  // Longer sculpted fairy ears with slight upward angle
  headCoords.push(
    [-3.5, 11.2 - neckY, 0], [-4.3, 11.7 - neckY, -0.2], [-5.0, 12.2 - neckY, -0.4],
    [3.5, 11.2 - neckY, 0], [4.3, 11.7 - neckY, -0.2], [5.0, 12.2 - neckY, -0.4],
  );
  addBeveledVoxelRun(headGroup, headCoords, unit, config.skinColor, {
    roughness: 0.65,
    metalness: 0.0,
    bevelScale: 0.24,
  });

  // Expressive articulated left & right eyes (blink + widen when curious!)
  const leftEyeGroup = new THREE.Group();
  leftEyeGroup.name = 'fairy-eye-left';
  leftEyeGroup.position.set(-1.2 * unit, (11.0 - neckY) * unit, 2.0 * unit);
  const rightEyeGroup = new THREE.Group();
  rightEyeGroup.name = 'fairy-eye-right';
  rightEyeGroup.position.set(1.2 * unit, (11.0 - neckY) * unit, 2.0 * unit);
  headGroup.add(leftEyeGroup, rightEyeGroup);

  for (const eg of [leftEyeGroup, rightEyeGroup]) {
    addBeveledVoxelRun(
      eg,
      [[0, 0.35, 0], [0, -0.35, 0]],
      unit,
      '#272026',
      { roughness: 0.14, metalness: 0.25, clearcoat: 0.9, sizeScale: 0.92 },
    );
    addBeveledVoxelRun(
      eg,
      [[0.22, 0.56, 0.4]],
      unit,
      '#ffffff',
      { emissive: '#ffffff', emissiveIntensity: 0.95, roughness: 0.1, sizeScale: 0.38 },
    );
    addBeveledVoxelRun(
      eg,
      [[0, -0.5, 0.34]],
      unit,
      config.wingColor,
      { emissive: config.wingColor, emissiveIntensity: 1.05, roughness: 0.12, sizeScale: 0.52 },
    );
  }

  // Articulated pixel eyebrows (asymmetric curious raise!)
  const leftBrow = new THREE.Mesh(
    new RoundedBoxGeometry(unit * 1.45, unit * 0.36, unit * 0.32, 1, unit * 0.1),
    new THREE.MeshStandardMaterial({ color: config.hairColor, roughness: 0.65 }),
  );
  leftBrow.position.set(-1.2 * unit, (12.2 - neckY) * unit, 2.08 * unit);
  const rightBrow = new THREE.Mesh(
    new RoundedBoxGeometry(unit * 1.45, unit * 0.36, unit * 0.32, 1, unit * 0.1),
    new THREE.MeshStandardMaterial({ color: config.hairColor, roughness: 0.65 }),
  );
  rightBrow.position.set(1.2 * unit, (12.2 - neckY) * unit, 2.08 * unit);
  // Rest pose bookkeeping for GLB export (F-12) — update() lerps these.
  leftBrow.name = 'fairy-brow-left';
  rightBrow.name = 'fairy-brow-right';
  leftBrow.userData.restY = leftBrow.position.y;
  rightBrow.userData.restY = rightBrow.position.y;
  headGroup.add(leftBrow, rightBrow);

  // Rosy pixel cheeks
  const cheekMat = new THREE.MeshStandardMaterial({
    color: '#ec9aa5',
    roughness: 0.72,
    emissive: new THREE.Color('#f08a9c'),
    emissiveIntensity: 0.15,
  });
  const leftCheek = new THREE.Mesh(
    new RoundedBoxGeometry(unit * 0.78, unit * 0.52, unit * 0.32, 1, unit * 0.12),
    cheekMat,
  );
  leftCheek.position.set(-2.1 * unit, (10.15 - neckY) * unit, 1.98 * unit);
  const rightCheek = leftCheek.clone();
  rightCheek.position.x = 2.1 * unit;
  headGroup.add(leftCheek, rightCheek);

  // Expressive mouth variants (normal smile, curious tiny 'o', happy arc)
  const mouthMat = new THREE.MeshStandardMaterial({ color: '#8f4752', roughness: 0.45 });
  const mouthNormal = new THREE.Mesh(
    new RoundedBoxGeometry(unit * 0.92, unit * 0.24, unit * 0.22, 1, unit * 0.08),
    mouthMat,
  );
  mouthNormal.position.set(0, (9.98 - neckY) * unit, 1.98 * unit);
  const mouthCurious = new THREE.Mesh(
    new THREE.TorusGeometry(unit * 0.32, unit * 0.11, 8, 16),
    mouthMat,
  );
  mouthCurious.position.set(0, (9.96 - neckY) * unit, 2.04 * unit);
  mouthCurious.visible = false;
  const mouthHappy = new THREE.Mesh(
    new THREE.TorusGeometry(unit * 0.52, unit * 0.11, 8, 16, Math.PI),
    mouthMat,
  );
  mouthHappy.rotation.z = Math.PI;
  mouthHappy.position.set(0, (10.18 - neckY) * unit, 2.02 * unit);
  mouthHappy.visible = false;
  headGroup.add(mouthNormal, mouthCurious, mouthHappy);

  // 7. Dense sculpted hair styles attached to articulated headGroup
  const hairCoords: Array<[number, number, number]> = [];
  for (let x = -2.8; x <= 2.8; x += 0.93) {
    for (let z = -2.4; z <= 1.2; z += 0.9) {
      hairCoords.push([x, 14.3 - neckY, z]);
      if (z <= -0.8) {
        hairCoords.push(
          [x, 13.4 - neckY, z],
          [x, 12.4 - neckY, z],
          [x, 11.4 - neckY, z],
          [x, 10.4 - neckY, z],
        );
      }
    }
  }
  hairCoords.push(
    [-2.7, 13.4 - neckY, 1.8], [-2.0, 13.5 - neckY, 2.1], [-1.0, 13.6 - neckY, 2.2],
    [0.0, 13.4 - neckY, 2.25], [1.0, 13.6 - neckY, 2.2], [2.0, 13.5 - neckY, 2.1], [2.7, 13.4 - neckY, 1.8],
    [-2.9, 12.5 - neckY, 1.2], [2.9, 12.5 - neckY, 1.2],
  );

  if (config.hairStyle === 'buns') {
    for (const side of [-1, 1]) {
      hairCoords.push(
        [side * 3.4, 14.6 - neckY, -0.6], [side * 4.2, 14.6 - neckY, -0.6],
        [side * 3.4, 15.4 - neckY, -0.6], [side * 4.2, 15.4 - neckY, -0.6],
        [side * 3.8, 15.9 - neckY, -0.6], [side * 3.6, 14.9 - neckY, 0.2],
        [side * 3.6, 14.9 - neckY, -1.4],
      );
    }
  } else if (config.hairStyle === 'bob') {
    for (const side of [-1, 1]) {
      for (let y = 9.0; y <= 13.5; y += 0.9) {
        hairCoords.push([side * 3.1, y - neckY, -0.3], [side * 3.0, y - neckY, -1.2]);
      }
    }
    for (let x = -2.2; x <= 2.2; x += 0.9) {
      hairCoords.push([x, 9.2 - neckY, -2.2], [x, 8.3 - neckY, -2.3]);
    }
  } else if (config.hairStyle === 'pixie') {
    hairCoords.push(
      [-0.8, 15.2 - neckY, 0], [0, 15.4 - neckY, 0.3], [0.9, 15.2 - neckY, -0.2],
      [0, 16.0 - neckY, -0.2], [-1.6, 15.1 - neckY, -0.9], [1.6, 15.1 - neckY, -0.9],
    );
  } else if (config.hairStyle === 'crown') {
    for (let x = -2.6; x <= 2.6; x += 0.86) {
      hairCoords.push([x, 15.2 - neckY, 0.3], [x, 15.2 - neckY, -0.6], [x, 15.2 - neckY, -1.4]);
    }
    hairCoords.push([0, 16.0 - neckY, 0.2]);
  }
  addBeveledVoxelRun(headGroup, hairCoords, unit, config.hairColor, {
    roughness: 0.62,
    metalness: 0.06,
    jitterTint: true,
    bevelScale: 0.24,
  });

  // Tiny botanical-tech fairy bot floating halo crown above head
  const crownRing = new THREE.Mesh(
    new THREE.TorusGeometry(unit * 2.8, unit * 0.22, 12, 36),
    new THREE.MeshPhysicalMaterial({
      color: config.accentColor,
      emissive: new THREE.Color(config.accentColor),
      emissiveIntensity: 0.7,
      roughness: 0.18,
      metalness: 0.88,
      clearcoat: 1,
    }),
  );
  crownRing.rotation.x = Math.PI / 2 - 0.18;
  crownRing.position.set(0, (16.8 - neckY) * unit, -0.3 * unit);
  headGroup.add(crownRing);

  // Cute tiny glowing fairy-bot antennae sprigs on head
  for (const side of [-1, 1]) {
    const antCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 1.1 * unit, (14.8 - neckY) * unit, 0),
      new THREE.Vector3(side * 1.8 * unit, (16.4 - neckY) * unit, 0.5 * unit),
      new THREE.Vector3(side * 2.2 * unit, (17.5 - neckY) * unit, 1.0 * unit),
    ]);
    const ant = new THREE.Mesh(
      new THREE.TubeGeometry(antCurve, 12, unit * 0.14, 8, false),
      new THREE.MeshStandardMaterial({ color: config.accentColor, metalness: 0.75, roughness: 0.28 }),
    );
    headGroup.add(ant);
    const tip = new THREE.Mesh(
      new THREE.SphereGeometry(unit * 0.42, 10, 8),
      new THREE.MeshStandardMaterial({
        color: config.wingColor,
        emissive: new THREE.Color(config.wingColor),
        emissiveIntensity: 1.4,
        roughness: 0.12,
      }),
    );
    tip.position.set(side * 2.2 * unit, (17.5 - neckY) * unit, 1.0 * unit);
    headGroup.add(tip);
  }

  // 8. Double-layered intricate beveled pixel wings (upper + lower iridescent panes + brass veins!)
  const wingPatterns: Record<FairyCustomization['wingStyle'], Array<[number, number]>> = {
    butterfly: [
      [1, 9], [2, 10], [3, 11], [4, 12], [5, 12], [6, 12], [6, 11], [5, 11], [4, 11], [3, 10],
      [2, 9], [3, 9], [4, 9], [5, 9], [6, 10], [5, 10], [4, 10],
      [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
      // lower wing lobe
      [1, 6], [2, 6], [3, 6], [4, 6], [2, 5], [3, 5], [4, 5], [2, 4], [3, 4], [3, 3],
    ],
    moth: [
      [1, 9], [2, 10], [3, 11], [4, 11], [5, 11], [6, 10], [7, 10], [7, 9], [6, 9], [5, 9], [4, 9],
      [3, 9], [2, 9], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [6, 8],
      [2, 6], [3, 6], [4, 6], [5, 6], [3, 5], [4, 5], [3, 4], [4, 4],
    ],
    leaf: [
      [1, 8], [2, 9], [3, 10], [4, 11], [5, 12], [6, 12], [5, 11], [4, 10], [3, 9], [2, 8],
      [3, 8], [4, 9], [5, 9], [6, 10], [4, 8], [5, 8], [3, 7], [2, 7], [1, 7],
      [2, 5], [3, 5], [4, 5], [2, 4], [3, 4],
    ],
    starlight: [
      [1, 9], [2, 10], [3, 11], [4, 12], [5, 13], [3, 10], [2, 9], [3, 9], [4, 9], [5, 9], [6, 9], [7, 9],
      [2, 8], [3, 8], [4, 8], [5, 8], [1, 7], [2, 7], [3, 7],
      [2, 5], [3, 5], [4, 4], [2, 4], [3, 3],
    ],
  };

  const leftWing = new THREE.Group();
  leftWing.position.set(-unit * 0.8, 0, -unit * 2.0);
  const rightWing = new THREE.Group();
  rightWing.position.set(unit * 0.8, 0, -unit * 2.0);

  const wCoordsL: Array<[number, number, number]> = wingPatterns[config.wingStyle].map(([x, y]) => [-x, y, 0]);
  const wCoordsR: Array<[number, number, number]> = wingPatterns[config.wingStyle].map(([x, y]) => [x, y, 0]);

  // Feather cells are pixel voxels: use box geometry on desktop too. The
  // mobile geometry LOD already replaces these RoundedBoxes with this same
  // BoxGeometry, so mobile/software output remains unchanged.
  const wingGeo = new THREE.BoxGeometry(unit * 0.94, unit * 0.94, unit * 0.34);
  const wingMat = new THREE.MeshPhysicalMaterial({
    color: config.wingColor,
    roughness: 0.14,
    metalness: 0.08,
    clearcoat: 1.0,
    iridescence: 0.9,
    iridescenceIOR: 1.35,
    transparent: true,
    opacity: 0.84,
    emissive: new THREE.Color(config.wingColor),
    emissiveIntensity: 0.45,
  });

  const makeWing = (coords: Array<[number, number, number]>, side: number) => {
    const grp = new THREE.Group();
    const inst = new THREE.InstancedMesh(wingGeo, wingMat, coords.length);
    const dummy = new THREE.Object3D();
    coords.forEach(([x, y, z], i) => {
      dummy.position.set(x * unit, y * unit, z * unit);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    grp.add(inst);

    // Ornate curved golden filigree vein frame along upper wing spine
    const veinCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 7.6 * unit, 0.05 * unit),
      new THREE.Vector3(side * 2.5 * unit, 9.8 * unit, 0.12 * unit),
      new THREE.Vector3(side * 5.8 * unit, 11.8 * unit, 0.05 * unit),
    ]);
    const vein = new THREE.Mesh(
      new THREE.TubeGeometry(veinCurve, 18, unit * 0.16, 8, false),
      new THREE.MeshStandardMaterial({ color: config.accentColor, metalness: 0.86, roughness: 0.22 }),
    );
    grp.add(vein);

    // Outer filigree bead tips
    const bead = new THREE.Mesh(
      new THREE.OctahedronGeometry(unit * 0.45, 1),
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        emissive: new THREE.Color(config.wingColor),
        emissiveIntensity: 1.25,
        roughness: 0.1,
      }),
    );
    bead.position.set(side * 6.0 * unit, 11.9 * unit, 0.05 * unit);
    grp.add(bead);
    return grp;
  };

  leftWing.add(makeWing(wCoordsL, -1));
  rightWing.add(makeWing(wCoordsR, 1));
  modelContainer.add(leftWing, rightWing);

  // 9. Intricate Multi-Part Wand in Right Hand
  const wandGroup = new THREE.Group();
  wandGroup.position.set(unit * 3.3, unit * 6.3, unit * 2.4);
  wandGroup.rotation.x = 0.36;

  // Turned wand shaft via LatheGeometry
  const wandPts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(unit * 0.38, unit * 0.2),
    new THREE.Vector2(unit * 0.26, unit * 1.4),
    new THREE.Vector2(unit * 0.42, unit * 3.0),
    new THREE.Vector2(unit * 0.24, unit * 5.4),
    new THREE.Vector2(unit * 0.48, unit * 6.4),
    new THREE.Vector2(0, unit * 6.6),
  ];
  const wandShaft = new THREE.Mesh(
    new THREE.LatheGeometry(wandPts, 16),
    new THREE.MeshStandardMaterial({ color: '#8f6038', roughness: 0.62, metalness: 0.14 }),
  );
  wandGroup.add(wandShaft);

  // Orbiting brass collar ring around wand tip
  const wRing = new THREE.Mesh(
    new THREE.TorusGeometry(unit * 1.45, unit * 0.15, 10, 28),
    new THREE.MeshStandardMaterial({ color: config.accentColor, metalness: 0.9, roughness: 0.18 }),
  );
  wRing.position.y = unit * 7.2;
  wRing.rotation.x = 0.7;
  wandGroup.add(wRing);

  let wandTipMesh: THREE.Mesh;
  if (config.wandStyle === 'crystal') {
    wandTipMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(unit * 1.25, 1),
      new THREE.MeshPhysicalMaterial({
        color: '#a3f4ee',
        emissive: new THREE.Color('#75e3db'),
        emissiveIntensity: 1.5,
        roughness: 0.08,
        clearcoat: 1,
      }),
    );
  } else if (config.wandStyle === 'acorn') {
    wandTipMesh = new THREE.Mesh(
      new THREE.SphereGeometry(unit * 1.15, 12, 10),
      new THREE.MeshStandardMaterial({
        color: '#cf9246',
        emissive: new THREE.Color('#ffc45e'),
        emissiveIntensity: 0.7,
        roughness: 0.42,
      }),
    );
  } else if (config.wandStyle === 'quill') {
    wandTipMesh = new THREE.Mesh(
      new RoundedBoxGeometry(unit * 0.95, unit * 2.6, unit * 0.4, 1, unit * 0.16),
      new THREE.MeshStandardMaterial({
        color: '#f5ece0',
        emissive: new THREE.Color('#ffecc2'),
        emissiveIntensity: 0.85,
      }),
    );
  } else {
    // 5-pointed extruded beveled star!
    const starShape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const r = i % 2 === 0 ? unit * 1.45 : unit * 0.68;
      if (i === 0) starShape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    starShape.closePath();
    const starGeo = new THREE.ExtrudeGeometry(starShape, {
      depth: unit * 0.42,
      bevelEnabled: true,
      bevelThickness: unit * 0.12,
      bevelSize: unit * 0.1,
      bevelSegments: 2,
    });
    starGeo.center();
    wandTipMesh = new THREE.Mesh(
      starGeo,
      new THREE.MeshPhysicalMaterial({
        color: '#ffe88c',
        emissive: new THREE.Color('#ffd047'),
        emissiveIntensity: 1.55,
        roughness: 0.18,
        metalness: 0.55,
        clearcoat: 1,
      }),
    );
  }
  wandTipMesh.position.y = unit * 7.25;
  wandGroup.add(wandTipMesh);
  modelContainer.add(wandGroup);

  // 10. Orbiting pixel sparkles
  const sparkleCount = 28;
  const sparklePos = new Float32Array(sparkleCount * 3);
  const sparkleBase = new Float32Array(sparkleCount * 3);
  for (let i = 0; i < sparkleCount; i++) {
    const a = (i / sparkleCount) * Math.PI * 2;
    const rad = 0.48 + (i % 4) * 0.12;
    const h = 0.15 + ((i * 7) % 12) * 0.085;
    sparkleBase[i * 3] = Math.cos(a) * rad;
    sparkleBase[i * 3 + 1] = h;
    sparkleBase[i * 3 + 2] = Math.sin(a) * rad;
    sparklePos[i * 3] = sparkleBase[i * 3];
    sparklePos[i * 3 + 1] = h;
    sparklePos[i * 3 + 2] = sparkleBase[i * 3 + 2];
  }
  const sGeo = new THREE.BufferGeometry();
  sGeo.setAttribute('position', new THREE.BufferAttribute(sparklePos, 3));
  const sparklePoints = new THREE.Points(
    sGeo,
    new THREE.PointsMaterial({
      color: config.wingColor,
      size: 0.085,
      transparent: true,
      opacity: 0.88,
    }),
  );
  root.add(sparklePoints);

  // Soft golden floor aura ring directly under fairy
  const haloRing = new THREE.Mesh(
    new THREE.RingGeometry(0.36, 0.44, 36),
    new THREE.MeshBasicMaterial({
      color: config.accentColor,
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  haloRing.rotation.x = -Math.PI / 2;
  haloRing.position.y = -0.25;
  root.add(haloRing);

  // Invisible forgiving hit sphere for effortless mouse click & hover on the fairy bot
  const hitProxy = new THREE.Mesh(
    new THREE.SphereGeometry(0.95 * (config.scale || 1), 16, 12),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitProxy.position.y = 0.85;
  hitProxy.userData = { kind: 'fairy' };
  root.add(hitProxy);

  // Floating glowing '?' badge displayed when HITL input is required
  const curiousBadge = buildCuriousBadge(unit, config.accentColor);
  curiousBadge.position.set(0.58, 1.42, 0.15);
  root.add(curiousBadge);

  modelContainer.scale.setScalar((config.scale || 1) * 1.18);

  // F-08: collapse same-material static fairy parts (satchel, gem, wand,
  // skirt details…) into single draw calls. Everything the per-frame
  // update() animates — head group (tilt, eyes, brows, crown) and the
  // flapping wings — keeps its own meshes.
  const animatedFairyNodes = new Set<THREE.Object3D>([
    headGroup,
    leftWing,
    rightWing,
  ]);
  const skipAnimatedFairyNodes = (mesh: THREE.Mesh, stopAt: THREE.Object3D) => {
    let node: THREE.Object3D | null = mesh;
    while (node && node !== stopAt) {
      if (animatedFairyNodes.has(node)) return true;
      node = node.parent;
    }
    return false;
  };
  const headAnimated = new Set<THREE.Object3D>([
    leftEyeGroup,
    rightEyeGroup,
    leftBrow,
    rightBrow,
    crownRing,
    mouthNormal,
    mouthCurious,
    mouthHappy,
  ]);
  const skipHeadAnimation = (mesh: THREE.Mesh) => {
    let node: THREE.Object3D | null = mesh;
    while (node && node !== headGroup) {
      if (headAnimated.has(node)) return true;
      node = node.parent;
    }
    return false;
  };

  const profileVariants: THREE.Object3D[] = [
    mouthNormal,
    mouthCurious,
    mouthHappy,
    curiousBadge,
  ];
  const trimDesktopRigWithExpressionReserve = (budget: number) => {
    // Reserve the most expensive live expression (curious + its optional
    // badge), and keep every authored face, hair, wing, and wand mesh intact.
    const expressionProfiles = [
      [mouthNormal],
      [mouthCurious, curiousBadge],
      [mouthHappy],
    ];
    const variantVisibility = profileVariants.map((node) => node.visible);
    profileVariants.forEach((node) => {
      node.visible = false;
    });

    // Compact only lower-priority skirt-tip / ornamental-trim voxel runs.
    // Boots, limbs, core skirt, hair, face, and feather pattern keep full detail.
    let accentVoxelTriangles = 0;
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (
        !mesh.isMesh ||
        mesh.userData.fairyVoxelPart !== body.name ||
        mesh.userData.fairyVoxelRole !== 'accent' ||
        !mesh.geometry?.getAttribute('position')
      ) {
        return;
      }
      let node: THREE.Object3D | null = mesh;
      while (node && node !== root) {
        if (!node.visible) return;
        node = node.parent;
      }
      if (!node?.visible) return;
      const positions = mesh.geometry.getAttribute('position');
      const instances = (mesh as THREE.InstancedMesh).isInstancedMesh
        ? (mesh as THREE.InstancedMesh).count
        : 1;
      accentVoxelTriangles += ((mesh.geometry.index?.count ?? positions.count) / 3) * instances;
    });
    const fixedTriangles = countObjectTriangles(root) - accentVoxelTriangles;

    let expressionReserve = 0;
    for (const profile of expressionProfiles) {
      profile.forEach((node) => {
        node.visible = true;
      });
      const profileTriangles = profile.reduce(
        (total, node) => total + countObjectTriangles(node),
        0,
      );
      expressionReserve = Math.max(expressionReserve, profileTriangles);
      profile.forEach((node) => {
        node.visible = false;
      });
    }
    profileVariants.forEach((node, index) => {
      node.visible = variantVisibility[index];
    });

    const preferredAccentBudget = Math.floor(accentVoxelTriangles * 0.55);
    const remainingAccentBudget = Math.max(0, budget - fixedTriangles - expressionReserve);
    const variantNodes = new Set(profileVariants);
    const skipNonAccentOrExpressionVoxel = (mesh: THREE.Mesh) => {
      if (
        mesh.userData.fairyVoxelRun !== true ||
        mesh.userData.fairyVoxelPart !== body.name ||
        mesh.userData.fairyVoxelRole !== 'accent'
      ) {
        return true;
      }
      let node: THREE.Object3D | null = mesh;
      while (node && node !== root) {
        if (variantNodes.has(node)) return true;
        node = node.parent;
      }
      return false;
    };
    return trimToTriangleBudget(
      root,
      Math.min(preferredAccentBudget, remainingAccentBudget),
      skipNonAccentOrExpressionVoxel,
    );
  };

  if (isMobileTier) {
    // Preserve mobile/software LOD and trimming behavior: coarse-pointer
    // mobile keeps its existing 5k trim, and software WebGL reserves all
    // expression variants under its 1.9k internal target.
    applyMobileGeometryLod(modelContainer, isSoftwareTier ? 0.2 : 0.5);
    if (isSoftwareTier) {
      const priorVisibility = profileVariants.map((node) => node.visible);
      profileVariants.forEach((node) => {
        node.visible = true;
      });
      trimToTriangleBudget(root, 1_900, () => false);
      profileVariants.forEach((node, index) => {
        node.visible = priorVisibility[index];
      });
    } else {
      trimToTriangleBudget(root, 5_000, () => false);
    }
    mergeMobileStaticByMaterial(modelContainer, {
      skip: (mesh) => skipAnimatedFairyNodes(mesh, modelContainer),
    });
    mergeMobileStaticByMaterial(headGroup, { skip: skipHeadAnimation });
    mergeMobileStaticByMaterial(leftEyeGroup);
    mergeMobileStaticByMaterial(rightEyeGroup);
    mergeMobileStaticByMaterial(leftWing);
    mergeMobileStaticByMaterial(rightWing);
  } else {
    // Desktop keeps its full-resolution geometry and compacts lower-priority
    // body voxels, leaving expressive detail comfortably under the 12k LOD0 cap.
    trimDesktopRigWithExpressionReserve(12_000);
    mergeStaticByMaterial(modelContainer, {
      skip: (mesh) => skipAnimatedFairyNodes(mesh, modelContainer),
    });
    mergeStaticByMaterial(headGroup, { skip: skipHeadAnimation });
    mergeStaticByMaterial(leftEyeGroup, {});
    mergeStaticByMaterial(rightEyeGroup, {});
  }

  return {
    root,
    modelContainer,
    hitProxy,
    leftWing,
    rightWing,
    wandGlow: wandTipMesh,
    sparklePoints,
    sparkleBase,
    haloRing,
    crownRing,
    curiousBadge,
    isCustomGlb: false,
    update: (
      elapsed: number,
      speed: number,
      hoverSpeed: number,
      showTrail: boolean,
      expression: FairyExpression = 'normal',
      isHovered = false,
      dt = 1 / 60,
    ) => {
      // F-12: a .glb export is snapshotting the rest pose — don't write
      // live animation over it.
      if (glbExportInProgress) return;
      const isCurious = expression === 'curious';
      const isThinking = expression === 'thinking';
      const isHappy = expression === 'happy';

      // Frame-rate-independent damping: matches the old per-frame lerps
      // (0.14 ≈ k9, 0.18 ≈ k12 at 60fps) at any refresh rate (F-12).
      const dampTilt = dampFactor(9, dt);
      const dampBrow = dampFactor(12, dt);

      const bob = Math.sin(elapsed * 3.1 * hoverSpeed) * (isCurious ? 0.08 : 0.12);
      modelContainer.position.y = bob + 0.35;
      modelContainer.rotation.x = isCurious ? -0.06 : Math.min(0.28, speed * 0.055);

      // Cute head tilt & brow/eye/mouth expressions
      const targetTiltZ = isCurious
        ? 0.24 + Math.sin(elapsed * 2.2) * 0.04
        : isThinking
          ? -0.14 + Math.sin(elapsed * 1.8) * 0.03
          : isHappy
            ? Math.sin(elapsed * 4.5) * 0.06
            : Math.sin(elapsed * 1.1) * 0.025;
      const targetTiltX = isCurious ? -0.08 : isThinking ? -0.16 : 0;
      headGroup.rotation.z = THREE.MathUtils.lerp(headGroup.rotation.z, targetTiltZ, dampTilt);
      headGroup.rotation.x = THREE.MathUtils.lerp(headGroup.rotation.x, targetTiltX, dampTilt);

      // Natural blinking
      const blinkCycle = elapsed % 4.3;
      const blinkScale = blinkCycle > 4.14 ? 0.15 : isCurious ? 1.2 : 1.0;
      leftEyeGroup.scale.set(isCurious ? 1.14 : 1.0, blinkScale, 1.0);
      rightEyeGroup.scale.set(isCurious ? 1.14 : 1.0, blinkScale, 1.0);

      // Asymmetric curious eyebrows
      const browBaseY = (12.2 - neckY) * unit;
      leftBrow.position.y = THREE.MathUtils.lerp(
        leftBrow.position.y,
        browBaseY + (isCurious ? unit * 0.72 : isHappy ? unit * 0.35 : 0),
        dampBrow,
      );
      leftBrow.rotation.z = THREE.MathUtils.lerp(
        leftBrow.rotation.z,
        isCurious ? 0.28 : isThinking ? -0.22 : 0,
        dampBrow,
      );
      rightBrow.position.y = THREE.MathUtils.lerp(
        rightBrow.position.y,
        browBaseY + (isCurious ? -unit * 0.12 : isHappy ? unit * 0.35 : 0),
        dampBrow,
      );
      rightBrow.rotation.z = THREE.MathUtils.lerp(
        rightBrow.rotation.z,
        isCurious ? 0.18 : isThinking ? 0.22 : 0,
        dampBrow,
      );

      // Blushing cheeks intensify slightly when hovered or curious
      cheekMat.emissiveIntensity = isHovered || isCurious || isHappy ? 0.42 : 0.15;

      // Mouth state
      mouthNormal.visible = !isCurious && !isHappy;
      mouthCurious.visible = isCurious;
      mouthHappy.visible = isHappy;

      // Floating glowing '?' question mark badge
      curiousBadge.visible = isCurious;
      if (isCurious) {
        curiousBadge.position.set(
          0.56,
          1.45 + Math.sin(elapsed * 3.6) * 0.08,
          0.18,
        );
        curiousBadge.rotation.y = Math.sin(elapsed * 1.9) * 0.24;
      }

      const flapFreq = (isCurious ? 12.0 : 9.5 + speed * 5) * hoverSpeed;
      const flap = Math.sin(elapsed * flapFreq) * (isCurious ? 0.5 : 0.42);
      leftWing.rotation.y = 0.3 + flap;
      rightWing.rotation.y = -0.3 - flap;

      if (wandTipMesh) {
        wandTipMesh.rotation.y = elapsed * (isThinking ? 4.2 : 2.1);
      }
      wRing.rotation.z = -elapsed * (isThinking ? 3.2 : 1.5);
      crownRing.rotation.z = elapsed * (isCurious ? 1.8 : 0.8);

      // Sparkles also burst when the fairy is happy (celebration, P7).
      sparklePoints.visible = showTrail || isCurious || isHappy;
      if (sparklePoints.visible) {
        const attr = sparklePoints.geometry.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < sparkleCount; i++) {
          const ang = elapsed * (isCurious ? 2.1 : 1.2) + i * 0.52;
          const bx = sparkleBase[i * 3];
          const by = sparkleBase[i * 3 + 1];
          const bz = sparkleBase[i * 3 + 2];
          attr.setXYZ(
            i,
            bx * Math.cos(ang * 0.38) - bz * Math.sin(ang * 0.38),
            by + Math.sin(ang * 2.0) * 0.09 + 0.28,
            bx * Math.sin(ang * 0.38) + bz * Math.cos(ang * 0.38),
          );
        }
        attr.needsUpdate = true;
      }
      const haloMat = haloRing.material as THREE.MeshBasicMaterial;
      haloMat.opacity = isHovered ? 0.92 : isCurious ? 0.82 : 0.55;
      haloRing.scale.setScalar(isHovered ? 1.18 : 1.0);
      haloRing.rotation.z = elapsed * 0.4;
    },
    dispose: () => {
      disposeRigResources(root);
    },
  };
}

/**
 * Exports the current pixelized fairy avatar rig to a genuine binary .glb (glTF 2.0) ArrayBuffer!
 */
export function exportFairyToGlb(rig: FairyAvatarRig): Promise<ArrayBuffer> {
  // F-12: the live rig is mid-bob / mid-flap — snapshot every transform,
  // snap to the rest pose for the serialization, then restore so playback
  // continues without a pop. `glbExportInProgress` stops update() from
  // writing animation over the rest pose while the exporter runs.
  type Saved = {
    obj: THREE.Object3D;
    p: THREE.Vector3;
    r: THREE.Euler;
    s: THREE.Vector3;
  };
  const saved: Saved[] = [];
  rig.modelContainer.traverse((obj) => {
    saved.push({
      obj,
      p: obj.position.clone(),
      r: obj.rotation.clone(),
      s: obj.scale.clone(),
    });
  });

  // Rest pose for the nodes update() drives.
  rig.modelContainer.position.y = 0.35;
  rig.modelContainer.rotation.set(0, 0, 0);
  rig.leftWing.rotation.set(0, 0.3, 0);
  rig.rightWing.rotation.set(0, -0.3, 0);
  if (rig.crownRing) rig.crownRing.rotation.z = 0;
  if (rig.wandGlow) rig.wandGlow.rotation.y = 0;
  const head = rig.modelContainer.getObjectByName('fairy-head-group');
  if (head) head.rotation.set(0, 0, 0);
  for (const eyeName of ['fairy-eye-left', 'fairy-eye-right']) {
    const eye = rig.modelContainer.getObjectByName(eyeName);
    if (eye) eye.scale.set(1, 1, 1);
  }
  for (const browName of ['fairy-brow-left', 'fairy-brow-right']) {
    const brow = rig.modelContainer.getObjectByName(browName);
    if (brow) {
      brow.rotation.z = 0;
      const restY = brow.userData.restY;
      if (typeof restY === 'number') brow.position.y = restY;
    }
  }

  const restore = () => {
    for (const { obj, p, r, s } of saved) {
      obj.position.copy(p);
      obj.rotation.copy(r);
      obj.scale.copy(s);
    }
  };

  glbExportInProgress = true;
  return new Promise((resolve, reject) => {
    const exporter = new GLTFExporter();
    const settle = (fn: () => void) => {
      restore();
      glbExportInProgress = false;
      fn();
    };
    exporter.parse(
      rig.modelContainer,
      (result) =>
        settle(() => {
          if (result instanceof ArrayBuffer) {
            resolve(result);
          } else {
            const json = JSON.stringify(result);
            resolve(new TextEncoder().encode(json).buffer);
          }
        }),
      (err) => settle(() => reject(err)),
      { binary: true },
    );
  });
}

/**
 * Parses a user-uploaded .glb file with GLTFLoader and wraps it in a FairyAvatarRig.
 */
export async function loadCustomFairyGlb(
  buffer: ArrayBuffer,
  config: FairyCustomization,
): Promise<FairyAvatarRig> {
  const loader = new GLTFLoader();
  const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
    loader.parse(buffer, '', (parsed) => resolve(parsed), reject);
  });

  const root = new THREE.Group();
  root.name = 'fairy-avatar-root';
  const modelContainer = new THREE.Group();
  modelContainer.name = 'custom-glb-fairy';

  const loaded = gltf.scene;
  const box = new THREE.Box3().setFromObject(loaded);
  // An empty bounds box (no mesh geometry) would produce NaN transforms —
  // reject it so the caller can fall back to the built-in rig (F-10).
  if (box.isEmpty()) {
    throw new Error('the model contains no renderable geometry');
  }
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const normScale = 1.3 / maxDim;
  loaded.scale.setScalar(normScale);
  loaded.position.set(
    -center.x * normScale,
    -box.min.y * normScale,
    -center.z * normScale,
  );

  loaded.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const m = child as THREE.Mesh;
      m.castShadow = true;
      m.receiveShadow = true;
      if (config.pixelizeCustomGlb && m.material) {
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((mat) => {
          if ('flatShading' in mat) {
            (mat as THREE.MeshStandardMaterial).flatShading = true;
            mat.needsUpdate = true;
          }
          if ('map' in mat && (mat as THREE.MeshStandardMaterial).map) {
            const tex = (mat as THREE.MeshStandardMaterial).map!;
            tex.magFilter = THREE.NearestFilter;
            tex.minFilter = THREE.NearestFilter;
            tex.needsUpdate = true;
          }
        });
      }
    }
  });

  modelContainer.add(loaded);
  modelContainer.scale.setScalar(config.scale || 1);
  root.add(modelContainer);

  const sparkleCount = 22;
  const sparklePos = new Float32Array(sparkleCount * 3);
  const sparkleBase = new Float32Array(sparkleCount * 3);
  for (let i = 0; i < sparkleCount; i++) {
    const a = (i / sparkleCount) * Math.PI * 2;
    const rad = 0.55;
    sparkleBase[i * 3] = Math.cos(a) * rad;
    sparkleBase[i * 3 + 1] = 0.2 + (i % 4) * 0.2;
    sparkleBase[i * 3 + 2] = Math.sin(a) * rad;
  }
  const sGeo = new THREE.BufferGeometry();
  sGeo.setAttribute('position', new THREE.BufferAttribute(sparklePos, 3));
  const sparklePoints = new THREE.Points(
    sGeo,
    new THREE.PointsMaterial({ color: config.wingColor, size: 0.085, transparent: true, opacity: 0.85 }),
  );
  root.add(sparklePoints);

  const haloRing = new THREE.Mesh(
    new THREE.RingGeometry(0.4, 0.48, 36),
    new THREE.MeshBasicMaterial({
      color: config.accentColor,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  haloRing.rotation.x = -Math.PI / 2;
  haloRing.position.y = -0.25;
  root.add(haloRing);

  const hitProxy = new THREE.Mesh(
    new THREE.SphereGeometry(0.95 * (config.scale || 1), 16, 12),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitProxy.position.y = 0.85;
  hitProxy.userData = { kind: 'fairy' };
  root.add(hitProxy);

  const curiousBadge = buildCuriousBadge(0.056, config.accentColor);
  curiousBadge.position.set(0.58, 1.48, 0.15);
  root.add(curiousBadge);

  return {
    root,
    modelContainer,
    hitProxy,
    leftWing: new THREE.Group(),
    rightWing: new THREE.Group(),
    wandGlow: null,
    sparklePoints,
    sparkleBase,
    haloRing,
    crownRing: null,
    curiousBadge,
    isCustomGlb: true,
    update: (
      elapsed: number,
      speed: number,
      hoverSpeed: number,
      showTrail: boolean,
      expression: FairyExpression = 'normal',
      isHovered = false,
    ) => {
      // F-12: don't overwrite the rest pose while a .glb export snapshots it.
      if (glbExportInProgress) return;
      const isCurious = expression === 'curious';
      modelContainer.position.y = Math.sin(elapsed * 2.8 * hoverSpeed) * 0.1 + 0.35;
      modelContainer.rotation.x = isCurious ? -0.05 : Math.min(0.24, speed * 0.05);
      modelContainer.rotation.z = isCurious ? 0.18 + Math.sin(elapsed * 2.2) * 0.04 : 0;
      curiousBadge.visible = isCurious;
      if (isCurious) {
        curiousBadge.position.y = 1.48 + Math.sin(elapsed * 3.6) * 0.08;
      }
      sparklePoints.visible = showTrail || isCurious;
      if (sparklePoints.visible) {
        const attr = sparklePoints.geometry.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < sparkleCount; i++) {
          const ang = elapsed * 1.1 + i * 0.6;
          attr.setXYZ(
            i,
            sparkleBase[i * 3] * Math.cos(ang * 0.35) - sparkleBase[i * 3 + 2] * Math.sin(ang * 0.35),
            sparkleBase[i * 3 + 1] + Math.sin(ang * 2.0) * 0.08 + 0.25,
            sparkleBase[i * 3] * Math.sin(ang * 0.35) + sparkleBase[i * 3 + 2] * Math.cos(ang * 0.35),
          );
        }
        attr.needsUpdate = true;
      }
      const haloMat = haloRing.material as THREE.MeshBasicMaterial;
      haloMat.opacity = isHovered ? 0.92 : isCurious ? 0.8 : 0.55;
      haloRing.rotation.z = elapsed * 0.4;
    },
    dispose: () => {
      // Custom GLB rigs own loaded textures too (F-07 — map/normalMap/
      // roughnessMap/emissiveMap/aoMap survive a plain material dispose).
      disposeRigResources(root, true);
    },
  };
}

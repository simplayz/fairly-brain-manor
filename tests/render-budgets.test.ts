import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildStorybookManor } from '@/lib/three/manor-builder';
import { buildVoxelFairyRig } from '@/lib/three/fairy-avatar';
import { buildVoxelPetRig } from '@/lib/three/pet-avatar';
import { DEFAULT_MANOR_STATE } from '@/lib/default-data';
import type { ManorTextureSet } from '@/lib/three/textures';

/**
 * F-08 — §5.1 render budgets, verified node-side (WebGL cannot run in the
 * headless test environment, so the built scene graph is traversed and its
 * triangles / draw calls are counted with the same rules the renderer uses):
 *   - desktop: ≤ 250,000 triangles / ≤ 180 draw calls; desktop fairy LOD0
 *     ≤ 12,000 triangles,
 *   - mobile/software quality: ≤ 60,000 triangles and ≤ 80 draw calls,
 *     with per-item furniture ≤ 1,200 triangles / 3 calls,
 *   - a draw call = one visible mesh rendered with a non-array material
 *     (multi-material meshes would issue one call per group), plus one for
 *     each visible THREE.Points (sparkles).
 *
 * Textures are DOM/canvas-backed and unavailable in node — plain THREE.Texture
 * stand-ins satisfy the builder without touching the DOM.
 */
function stubTextures(): ManorTextureSet {
  const t = () => new THREE.Texture() as unknown as THREE.CanvasTexture;
  return {
    plasterBump: t(),
    woodOak: t(),
    woodBirch: t(),
    terracottaTile: t(),
    mossStone: t(),
    slateTile: t(),
    shingleBump: t(),
    mossGround: t(),
    windowGlow: t(),
    contactShadow: t(),
    rugPattern: t(),
    dispose: () => {},
  };
}

interface BudgetCounts {
  tris: number;
  calls: number;
}

function measureVisible(root: THREE.Object3D): BudgetCounts {
  root.updateMatrixWorld(true);
  let tris = 0;
  let calls = 0;
  root.traverse((obj) => {
    // Hidden anywhere up the chain → not rendered.
    let n: THREE.Object3D | null = obj;
    while (n) {
      if (!n.visible) return;
      n = n.parent;
    }
    const points = obj as THREE.Points;
    if (points.isPoints) {
      calls += 1;
      return;
    }
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (materials.every((m) => !m || m.visible === false)) return;
    const geo = mesh.geometry;
    if (!geo || !geo.getAttribute('position')) return;
    const pos = geo.getAttribute('position');
    const idxCount = geo.index ? geo.index.count : pos.count;
    const inst = mesh as THREE.InstancedMesh;
    const instances = inst.isInstancedMesh ? inst.count : 1;
    tris += (idxCount / 3) * instances;
    calls += Array.isArray(mesh.material)
      ? Math.max(1, geo.groups.length)
      : 1;
  });
  return { tris: Math.round(tris), calls };
}

function countPointLights(root: THREE.Object3D): number {
  let count = 0;
  root.traverse((obj) => {
    if ((obj as THREE.PointLight).isPointLight) count += 1;
  });
  return count;
}

describe('F-08 render budgets (node-side scene traverse)', () => {
  it('default scene stays within the §5.1 desktop budget (≤250k tris / ≤180 calls)', () => {
    const manor = buildStorybookManor(DEFAULT_MANOR_STATE, stubTextures());
    const fairy = buildVoxelFairyRig(DEFAULT_MANOR_STATE.fairy);
    const pet = buildVoxelPetRig('owl');
    const m = measureVisible(manor.root);
    const f = measureVisible(fairy.root);
    const p = measureVisible(pet.root);
    expect(countPointLights(manor.root)).toBeLessThanOrEqual(4);
    const total: BudgetCounts = {
      tris: m.tris + f.tris + p.tris,
      calls: m.calls + f.calls + p.calls,
    };
    // Guarded messages carry the measured numbers for the PR evidence.
    expect(
      total.tris,
      `desktop triangle budget: ${total.tris} > 250000 (manor ${m.tris} + fairy ${f.tris} + pet ${p.tris})`,
    ).toBeLessThanOrEqual(250_000);
    expect(
      total.calls,
      `desktop draw-call budget: ${total.calls} > 180 (manor ${m.calls} + fairy ${f.calls} + pet ${p.calls})`,
    ).toBeLessThanOrEqual(180);

    manor.dispose();
    fairy.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) mesh.geometry.dispose();
    });
    pet.dispose();
    expect(p.calls).toBe(1);
    expect(p.tris).toBeLessThanOrEqual(240);
  });

  it('mobile-tier scene stays within the stricter software budget (≤60k tris / ≤80 calls)', () => {
    const manor = buildStorybookManor(DEFAULT_MANOR_STATE, stubTextures(), { tier: 'mobile' });
    const fairy = buildVoxelFairyRig(DEFAULT_MANOR_STATE.fairy, { tier: 'mobile' });
    const pet = buildVoxelPetRig('owl');
    try {
      const m = measureVisible(manor.root);
      const f = measureVisible(fairy.root);
      const p = measureVisible(pet.root);
      expect(countPointLights(manor.root)).toBeLessThanOrEqual(2);
      const total: BudgetCounts = {
        tris: m.tris + f.tris + p.tris,
        calls: m.calls + f.calls + p.calls,
      };
      expect(
        total.tris,
        `mobile triangle budget: ${total.tris} > 60000 (manor ${m.tris} + fairy ${f.tris} + pet ${p.tris})`,
      ).toBeLessThanOrEqual(60_000);
      expect(
        total.calls,
        `mobile draw-call budget: ${total.calls} > 80 (manor ${m.calls} + fairy ${f.calls} + pet ${p.calls})`,
      ).toBeLessThanOrEqual(80);
      for (const itemGroup of manor.itemGroups.values()) {
        const item = measureVisible(itemGroup);
        expect(item.tris, `${itemGroup.name}: ${item.tris} tris`).toBeLessThanOrEqual(1_200);
        expect(item.calls, `${itemGroup.name}: ${item.calls} calls`).toBeLessThanOrEqual(3);
      }
      expect(f.tris, `mobile fairy: ${f.tris} tris`).toBeLessThanOrEqual(5_000);
      expect(p.calls, 'mobile pet draw calls').toBe(1);
      expect(p.tris, 'mobile pet triangles').toBeLessThanOrEqual(240);
    } finally {
      manor.dispose();
      fairy.dispose();
      pet.dispose();
    }
  });

  it('builds the software-WebGL tier with no point lights and a ≤2k fairy', () => {
    const manor = buildStorybookManor(DEFAULT_MANOR_STATE, stubTextures(), {
      tier: 'mobile',
      pointLightBudget: 0,
    });
    const fairy = buildVoxelFairyRig(DEFAULT_MANOR_STATE.fairy, { tier: 'software' });
    const pet = buildVoxelPetRig('owl');
    try {
      expect(countPointLights(manor.root)).toBe(0);
      const fairyBudget = measureVisible(fairy.root);
      const manorBudget = measureVisible(manor.root);
      const petBudget = measureVisible(pet.root);
      expect(fairyBudget.tris, `software fairy: ${fairyBudget.tris} tris`).toBeLessThanOrEqual(2_000);
      expect(manorBudget.tris + fairyBudget.tris + petBudget.tris).toBeLessThanOrEqual(60_000);
      expect(manorBudget.calls + fairyBudget.calls + petBudget.calls).toBeLessThanOrEqual(80);
      expect(petBudget.calls).toBe(1);
      expect(petBudget.tris).toBeLessThanOrEqual(240);
      for (const expression of ['normal', 'curious', 'happy'] as const) {
        fairy.update(0, 1, 1, false, expression);
        const expressionTriangles = measureVisible(fairy.root).tris;
        expect(
          expressionTriangles,
          `software fairy (${expression}): ${expressionTriangles} tris`,
        ).toBeLessThanOrEqual(2_000);
      }
    } finally {
      manor.dispose();
      fairy.dispose();
      pet.dispose();
    }
  });

  it('keeps desktop fairy LOD0 within 12k triangles across expressions', () => {
    const fairy = buildVoxelFairyRig(DEFAULT_MANOR_STATE.fairy, { tier: 'desktop' });
    try {
      let coreBodyVoxels = 0;
      let originalCoreBodyVoxels = 0;
      let originalAccentVoxels = 0;
      let retainedAccentVoxels = 0;
      fairy.root.traverse((object) => {
        const mesh = object as THREE.InstancedMesh;
        if (
          !mesh.isInstancedMesh ||
          mesh.userData.fairyVoxelRun !== true ||
          mesh.userData.fairyVoxelPart !== 'fairy-voxel-body'
        ) {
          return;
        }
        const originalCount = Number(mesh.userData.fairyVoxelOriginalCount ?? mesh.count);
        if (mesh.userData.fairyVoxelRole === 'core') {
          coreBodyVoxels += mesh.count;
          originalCoreBodyVoxels += originalCount;
        } else if (mesh.userData.fairyVoxelRole === 'accent') {
          originalAccentVoxels += originalCount;
          retainedAccentVoxels += mesh.visible ? mesh.count : 0;
        }
      });
      expect(coreBodyVoxels).toBeGreaterThan(0);
      expect(coreBodyVoxels).toBe(originalCoreBodyVoxels);
      expect(retainedAccentVoxels).toBeLessThan(originalAccentVoxels);
      expect(retainedAccentVoxels).toBeLessThanOrEqual(originalAccentVoxels * 0.6);

      for (const name of [
        'fairy-head-group',
        'fairy-eye-left',
        'fairy-eye-right',
        'fairy-brow-left',
        'fairy-brow-right',
      ]) {
        expect(fairy.root.getObjectByName(name)?.visible, `${name} stays visible`).toBe(true);
      }
      expect(fairy.leftWing.visible).toBe(true);
      expect(fairy.rightWing.visible).toBe(true);
      expect(fairy.crownRing?.visible).toBe(true);
      expect(fairy.wandGlow).not.toBeNull();

      for (const expression of ['normal', 'curious', 'happy'] as const) {
        fairy.update(0, 1, 1, false, expression);
        const f = measureVisible(fairy.root);
        expect(f.tris, `desktop fairy (${expression}): ${f.tris} tris`).toBeLessThanOrEqual(12_000);
        expect(f.calls, `desktop fairy (${expression}): ${f.calls} calls`).toBeLessThanOrEqual(40);
        expect(fairy.curiousBadge.visible).toBe(expression === 'curious');
      }
    } finally {
      fairy.dispose();
    }
  });
});

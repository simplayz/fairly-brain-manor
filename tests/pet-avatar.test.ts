import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

import type { ChildAvatar } from '@/lib/application/child-preferences';
import {
  CHILD_PET_HIT_CENTER_HEIGHT,
  CHILD_PET_HIT_RADIUS,
} from '@/lib/application/child-pip-dock';
import { buildVoxelPetRig } from '@/lib/three/pet-avatar';

const avatars: ChildAvatar[] = ['bunny', 'fox', 'owl', 'cat'];

describe('voxel pet companion', () => {
  it.each(avatars)(
    'builds one normalized, animated instanced draw call for %s',
    (avatar) => {
      const rig = buildVoxelPetRig(avatar);
      try {
        const visibleMeshes: THREE.Mesh[] = [];
        rig.root.traverse((object) => {
          const mesh = object as THREE.Mesh;
          if (!mesh.isMesh) return;
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          if (materials.every((material) => material.visible)) visibleMeshes.push(mesh);
        });

        expect(visibleMeshes).toHaveLength(1);
        expect(rig.mesh.isInstancedMesh).toBe(true);
        expect(rig.mesh.count).toBeGreaterThan(0);
        expect(rig.mesh.castShadow).toBe(false);
        expect(rig.mesh.receiveShadow).toBe(false);
        expect(rig.hitProxy.position.y).toBe(CHILD_PET_HIT_CENTER_HEIGHT);
        expect((rig.hitProxy.geometry as THREE.SphereGeometry).parameters.radius).toBe(
          CHILD_PET_HIT_RADIUS,
        );
        expect((rig.hitProxy.material as THREE.MeshBasicMaterial).visible).toBe(false);
        expect(rig.root.userData).toEqual({ kind: 'pet', avatar });

        const position = rig.mesh.geometry.getAttribute('position');
        const triangles =
          ((rig.mesh.geometry.index?.count ?? position.count) / 3) * rig.mesh.count;
        expect(triangles).toBeLessThanOrEqual(240);

        rig.root.updateMatrixWorld(true);
        const bounds = new THREE.Box3().setFromObject(rig.modelContainer);
        const size = bounds.getSize(new THREE.Vector3());
        expect(size.y).toBeGreaterThan(0.5);
        expect(size.y).toBeLessThanOrEqual(0.83);
        expect(size.x).toBeLessThanOrEqual(0.91);
        expect(size.z).toBeLessThanOrEqual(0.91);

        const before = Array.from(rig.mesh.instanceMatrix.array);
        rig.update(1.25);
        const after = Array.from(rig.mesh.instanceMatrix.array);
        expect(after).not.toEqual(before);
      } finally {
        rig.dispose();
      }
    },
  );

  it('disposes both visible and hit-target GPU resources', () => {
    const rig = buildVoxelPetRig('owl');
    const meshDispose = vi.spyOn(rig.mesh, 'dispose');
    const geometryDispose = vi.spyOn(rig.mesh.geometry, 'dispose');
    const materialDispose = vi.spyOn(rig.mesh.material as THREE.Material, 'dispose');
    const hitGeometryDispose = vi.spyOn(rig.hitProxy.geometry, 'dispose');
    const hitMaterialDispose = vi.spyOn(
      rig.hitProxy.material as THREE.Material,
      'dispose',
    );

    rig.dispose();

    expect(meshDispose).toHaveBeenCalledOnce();
    expect(geometryDispose).toHaveBeenCalledOnce();
    expect(materialDispose).toHaveBeenCalledOnce();
    expect(hitGeometryDispose).toHaveBeenCalledOnce();
    expect(hitMaterialDispose).toHaveBeenCalledOnce();
    expect(rig.root.children).toHaveLength(0);
  });
});

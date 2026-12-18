import * as THREE from 'three';
import type { ChildAvatar } from '@/lib/application/child-preferences';
import {
  CHILD_PET_HIT_CENTER_HEIGHT,
  CHILD_PET_HIT_RADIUS,
} from '@/lib/application/child-pip-dock';

interface PetPart {
  position: [number, number, number];
  scale: [number, number, number];
  color: string;
  rotation?: [number, number, number];
  animate?: 'leftWing' | 'rightWing' | 'tail' | 'ears';
}

export interface VoxelPetRig {
  root: THREE.Group;
  modelContainer: THREE.Group;
  mesh: THREE.InstancedMesh;
  hitProxy: THREE.Mesh;
  update: (elapsed: number) => void;
  dispose: () => void;
}

const COMMON = {
  eye: '#2d2528',
  nose: '#5b3b3d',
  cream: '#fff3df',
} as const;

function partsForAvatar(avatar: ChildAvatar): PetPart[] {
  const parts: PetPart[] = [];
  const add = (
    position: [number, number, number],
    scale: [number, number, number],
    color: string,
    rotation?: [number, number, number],
    animate?: PetPart['animate'],
  ) => parts.push({ position, scale, color, rotation, animate });

  if (avatar === 'owl') {
    add([0, 0.34, 0], [0.42, 0.48, 0.34], '#9a6a4f');
    add([0, 0.67, 0], [0.46, 0.34, 0.38], '#a87658');
    add([0, 0.35, 0.18], [0.25, 0.3, 0.05], '#d8b78c');
    add([-0.12, 0.7, 0.2], [0.17, 0.17, 0.045], COMMON.cream);
    add([0.12, 0.7, 0.2], [0.17, 0.17, 0.045], COMMON.cream);
    add([-0.12, 0.7, 0.23], [0.065, 0.065, 0.035], COMMON.eye);
    add([0.12, 0.7, 0.23], [0.065, 0.065, 0.035], COMMON.eye);
    add([0, 0.61, 0.25], [0.09, 0.1, 0.08], '#e7b84f', [0, 0, Math.PI / 4]);
    add([-0.25, 0.39, 0], [0.12, 0.38, 0.28], '#805640', [0, 0, -0.12], 'leftWing');
    add([0.25, 0.39, 0], [0.12, 0.38, 0.28], '#805640', [0, 0, 0.12], 'rightWing');
    add([-0.15, 0.86, 0], [0.1, 0.18, 0.12], '#805640', [0, 0, -0.35], 'ears');
    add([0.15, 0.86, 0], [0.1, 0.18, 0.12], '#805640', [0, 0, 0.35], 'ears');
    add([-0.12, 0.08, 0.08], [0.12, 0.08, 0.2], '#e7b84f');
    add([0.12, 0.08, 0.08], [0.12, 0.08, 0.2], '#e7b84f');
    return parts;
  }

  const palette = avatar === 'bunny'
    ? { fur: '#f4eee5', accent: '#e7b4bd', tail: '#fffaf0' }
    : avatar === 'fox'
      ? { fur: '#d9824b', accent: '#fff0d8', tail: '#c96d3d' }
      : { fur: '#9299a8', accent: '#e7c6c9', tail: '#7d8494' };

  add([0, 0.3, 0], [0.38, 0.4, 0.3], palette.fur);
  add([0, 0.61, 0.02], [0.42, 0.34, 0.36], palette.fur);
  add([-0.11, 0.64, 0.2], [0.045, 0.055, 0.035], COMMON.eye);
  add([0.11, 0.64, 0.2], [0.045, 0.055, 0.035], COMMON.eye);
  add([0, 0.55, 0.23], [0.065, 0.05, 0.045], COMMON.nose);
  add([-0.12, 0.07, 0.08], [0.13, 0.12, 0.22], palette.fur);
  add([0.12, 0.07, 0.08], [0.13, 0.12, 0.22], palette.fur);

  if (avatar === 'bunny') {
    add([-0.12, 0.91, 0], [0.12, 0.42, 0.12], palette.fur, [0, 0, -0.08], 'ears');
    add([0.12, 0.91, 0], [0.12, 0.42, 0.12], palette.fur, [0, 0, 0.08], 'ears');
    add([-0.12, 0.92, 0.065], [0.055, 0.3, 0.025], palette.accent, [0, 0, -0.08], 'ears');
    add([0.12, 0.92, 0.065], [0.055, 0.3, 0.025], palette.accent, [0, 0, 0.08], 'ears');
    add([0, 0.28, -0.22], [0.18, 0.18, 0.18], palette.tail);
  } else if (avatar === 'fox') {
    add([-0.15, 0.82, 0], [0.16, 0.25, 0.16], palette.fur, [0, 0, -0.35], 'ears');
    add([0.15, 0.82, 0], [0.16, 0.25, 0.16], palette.fur, [0, 0, 0.35], 'ears');
    add([0, 0.52, 0.2], [0.24, 0.14, 0.12], palette.accent);
    add([0, 0.31, 0.16], [0.2, 0.25, 0.05], palette.accent);
    add([0, 0.28, -0.28], [0.22, 0.22, 0.38], palette.tail, [0.35, 0, 0], 'tail');
    add([0, 0.42, -0.48], [0.18, 0.18, 0.24], palette.accent, [0.35, 0, 0], 'tail');
  } else {
    add([-0.15, 0.81, 0], [0.16, 0.22, 0.15], palette.fur, [0, 0, -0.35], 'ears');
    add([0.15, 0.81, 0], [0.16, 0.22, 0.15], palette.fur, [0, 0, 0.35], 'ears');
    add([-0.15, 0.82, 0.08], [0.07, 0.12, 0.025], palette.accent, [0, 0, -0.35], 'ears');
    add([0.15, 0.82, 0.08], [0.07, 0.12, 0.025], palette.accent, [0, 0, 0.35], 'ears');
    add([0, 0.51, 0.2], [0.2, 0.12, 0.1], COMMON.cream);
    add([0, 0.25, -0.25], [0.1, 0.1, 0.34], palette.tail, [0.5, 0, 0], 'tail');
    add([0.08, 0.43, -0.42], [0.1, 0.28, 0.1], palette.tail, [-0.35, 0, 0], 'tail');
    add([-0.2, 0.54, 0.25], [0.22, 0.018, 0.018], COMMON.eye);
    add([0.2, 0.54, 0.25], [0.22, 0.018, 0.018], COMMON.eye);
  }
  return parts;
}

/** A tiny animated animal companion rendered in one instanced draw call. */
export function buildVoxelPetRig(avatar: ChildAvatar): VoxelPetRig {
  const root = new THREE.Group();
  root.name = 'child-pet-root';
  root.userData = { kind: 'pet', avatar };
  const modelContainer = new THREE.Group();
  modelContainer.name = 'child-pet-model';
  root.add(modelContainer);

  const parts = partsForAvatar(avatar);
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.76,
    metalness: 0,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, parts.length);
  mesh.name = `child-pet-${avatar}`;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  modelContainer.add(mesh);

  const hitProxy = new THREE.Mesh(
    new THREE.SphereGeometry(CHILD_PET_HIT_RADIUS, 12, 8),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitProxy.name = 'child-pet-hit-target';
  hitProxy.position.y = CHILD_PET_HIT_CENTER_HEIGHT;
  hitProxy.userData = { kind: 'pet', avatar };
  root.add(hitProxy);

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const setPartMatrix = (index: number, part: PetPart, elapsed = 0) => {
    const rotation = part.rotation ?? [0, 0, 0];
    let [rx, ry, rz] = rotation;
    if (part.animate === 'leftWing') rz -= Math.sin(elapsed * 7) * 0.35;
    if (part.animate === 'rightWing') rz += Math.sin(elapsed * 7) * 0.35;
    if (part.animate === 'tail') ry += Math.sin(elapsed * 4) * 0.35;
    if (part.animate === 'ears') rx += Math.sin(elapsed * 3 + index) * 0.06;
    dummy.position.set(...part.position);
    dummy.rotation.set(rx, ry, rz);
    dummy.scale.set(...part.scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  };

  parts.forEach((part, index) => {
    setPartMatrix(index, part);
    mesh.setColorAt(index, color.set(part.color));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();

  // Normalize every animal to the same small companion footprint. The root
  // remains free for the viewport's dock scaling and roaming animation.
  const bounds = mesh.boundingBox;
  if (bounds) {
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const normalization = Math.min(1, 0.82 / size.y, 0.9 / size.x, 0.9 / size.z);
    modelContainer.scale.setScalar(normalization);
    modelContainer.position.set(
      -center.x * normalization,
      -bounds.min.y * normalization,
      -center.z * normalization,
    );
  }

  return {
    root,
    modelContainer,
    mesh,
    hitProxy,
    update: (elapsed: number) => {
      parts.forEach((part, index) => {
        if (part.animate) setPartMatrix(index, part, elapsed);
      });
      mesh.instanceMatrix.needsUpdate = true;
      modelContainer.rotation.x = Math.sin(elapsed * 2.4) * 0.035;
    },
    dispose: () => {
      mesh.dispose();
      geometry.dispose();
      material.dispose();
      hitProxy.geometry.dispose();
      (hitProxy.material as THREE.Material).dispose();
      root.clear();
    },
  };
}

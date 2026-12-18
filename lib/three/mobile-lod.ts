import * as THREE from 'three';

function numericParam(params: Record<string, unknown>, key: string, fallback: number): number {
  const value = params[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Build the same broad shape with fewer subdivisions for the coarse-pointer
 * renderer tier. Curved silhouettes are kept; only the sub-pixel tessellation
 * used by the desktop tier is removed.
 */
function makeMobileGeometry(source: THREE.BufferGeometry): THREE.BufferGeometry | null {
  const params = (source as THREE.BufferGeometry & { parameters?: Record<string, unknown> }).parameters ?? {};

  switch (source.type) {
    case 'RoundedBoxGeometry': {
      source.computeBoundingBox();
      const size = source.boundingBox?.getSize(new THREE.Vector3());
      if (!size) return null;
      return new THREE.BoxGeometry(size.x, size.y, size.z);
    }
    case 'SphereGeometry': {
      return new THREE.SphereGeometry(
        numericParam(params, 'radius', 1),
        Math.max(6, Math.floor(numericParam(params, 'widthSegments', 16) * 0.5)),
        Math.max(4, Math.floor(numericParam(params, 'heightSegments', 12) * 0.5)),
        numericParam(params, 'phiStart', 0),
        numericParam(params, 'phiLength', Math.PI * 2),
        numericParam(params, 'thetaStart', 0),
        numericParam(params, 'thetaLength', Math.PI),
      );
    }
    case 'CylinderGeometry':
    case 'ConeGeometry': {
      const radialSegments = Math.max(6, Math.floor(numericParam(params, 'radialSegments', 16) * 0.5));
      const heightSegments = Math.max(1, Math.floor(numericParam(params, 'heightSegments', 1) * 0.5));
      if (source.type === 'ConeGeometry') {
        return new THREE.ConeGeometry(
          numericParam(params, 'radius', 1),
          numericParam(params, 'height', 1),
          radialSegments,
          heightSegments,
          Boolean(params.openEnded),
          numericParam(params, 'thetaStart', 0),
          numericParam(params, 'thetaLength', Math.PI * 2),
        );
      }
      return new THREE.CylinderGeometry(
        numericParam(params, 'radiusTop', 1),
        numericParam(params, 'radiusBottom', 1),
        numericParam(params, 'height', 1),
        radialSegments,
        heightSegments,
        Boolean(params.openEnded),
        numericParam(params, 'thetaStart', 0),
        numericParam(params, 'thetaLength', Math.PI * 2),
      );
    }
    case 'TorusGeometry':
      return new THREE.TorusGeometry(
        numericParam(params, 'radius', 1),
        numericParam(params, 'tube', 0.4),
        Math.max(4, Math.floor(numericParam(params, 'radialSegments', 8) * 0.5)),
        Math.max(8, Math.floor(numericParam(params, 'tubularSegments', 12) * 0.5)),
        numericParam(params, 'arc', Math.PI * 2),
      );
    case 'LatheGeometry': {
      const points = params.points;
      if (!Array.isArray(points)) return null;
      return new THREE.LatheGeometry(
        points as THREE.Vector2[],
        Math.max(8, Math.floor(numericParam(params, 'segments', 12) * 0.5)),
      );
    }
    case 'TubeGeometry': {
      const path = params.path;
      if (!(path instanceof THREE.Curve)) return null;
      return new THREE.TubeGeometry(
        path as THREE.Curve<THREE.Vector3>,
        Math.max(8, Math.floor(numericParam(params, 'tubularSegments', 16) * 0.5)),
        numericParam(params, 'radius', 1),
        Math.max(4, Math.floor(numericParam(params, 'radialSegments', 8) * 0.5)),
        Boolean(params.closed),
      );
    }
    case 'CapsuleGeometry':
      return new THREE.CapsuleGeometry(
        numericParam(params, 'radius', 1),
        numericParam(params, 'length', 1),
        Math.max(2, Math.floor(numericParam(params, 'capSegments', 4) * 0.5)),
        Math.max(6, Math.floor(numericParam(params, 'radialSegments', 8) * 0.5)),
      );
    case 'CircleGeometry':
      return new THREE.CircleGeometry(
        numericParam(params, 'radius', 1),
        Math.max(8, Math.floor(numericParam(params, 'segments', 16) * 0.5)),
        numericParam(params, 'thetaStart', 0),
        numericParam(params, 'thetaLength', Math.PI * 2),
      );
    case 'RingGeometry':
      return new THREE.RingGeometry(
        numericParam(params, 'innerRadius', 0.5),
        numericParam(params, 'outerRadius', 1),
        Math.max(8, Math.floor(numericParam(params, 'thetaSegments', 16) * 0.5)),
        Math.max(1, Math.floor(numericParam(params, 'phiSegments', 1) * 0.5)),
        numericParam(params, 'thetaStart', 0),
        numericParam(params, 'thetaLength', Math.PI * 2),
      );
    case 'IcosahedronGeometry':
      return new THREE.IcosahedronGeometry(
        numericParam(params, 'radius', 1),
        Math.min(1, numericParam(params, 'detail', 0)),
      );
    case 'OctahedronGeometry':
      return new THREE.OctahedronGeometry(
        numericParam(params, 'radius', 1),
        Math.min(1, numericParam(params, 'detail', 0)),
      );
    case 'PlaneGeometry':
      return new THREE.PlaneGeometry(
        numericParam(params, 'width', 1),
        numericParam(params, 'height', 1),
        Math.max(1, Math.floor(numericParam(params, 'widthSegments', 1) * 0.5)),
        Math.max(1, Math.floor(numericParam(params, 'heightSegments', 1) * 0.5)),
      );
    default:
      return null;
  }
}

function compactInstances(mesh: THREE.InstancedMesh, ratio: number): void {
  const oldCount = mesh.count;
  if (oldCount === 0 || ratio >= 1) return;
  const nextCount = Math.max(1, Math.floor(oldCount * ratio));
  if (nextCount >= oldCount) return;

  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  for (let i = 0; i < nextCount; i++) {
    // Evenly sample across the original order. For scatter and row-based
    // instances this preserves coverage better than truncating the tail.
    const sourceIndex = Math.min(oldCount - 1, Math.floor(((i + 0.5) * oldCount) / nextCount));
    mesh.getMatrixAt(sourceIndex, matrix);
    mesh.setMatrixAt(i, matrix);
    if (mesh.instanceColor) {
      mesh.getColorAt(sourceIndex, color);
      mesh.setColorAt(i, color);
    }
  }
  mesh.count = nextCount;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
}

/** Replace sub-pixel tessellation and thin repeated scatter for mobile. */
export function applyMobileGeometryLod(root: THREE.Object3D, instanceRatio = 0.5): void {
  const replacements = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;

    let lowGeometry = replacements.get(mesh.geometry);
    if (!lowGeometry) {
      lowGeometry = makeMobileGeometry(mesh.geometry) ?? mesh.geometry;
      replacements.set(mesh.geometry, lowGeometry);
    }
    if (lowGeometry !== mesh.geometry) mesh.geometry = lowGeometry;

    const instanced = mesh as THREE.InstancedMesh;
    if (instanced.isInstancedMesh) compactInstances(instanced, instanceRatio);
  });
  root.updateMatrixWorld(true);
}

function meshTriangles(mesh: THREE.Mesh): number {
  const positions = mesh.geometry?.getAttribute('position');
  if (!positions) return 0;
  const indexCount = mesh.geometry.index?.count ?? positions.count;
  const instances = (mesh as THREE.InstancedMesh).isInstancedMesh
    ? (mesh as THREE.InstancedMesh).count
    : 1;
  return (indexCount / 3) * instances;
}

function visibleInTree(mesh: THREE.Mesh, root: THREE.Object3D): boolean {
  let node: THREE.Object3D | null = mesh;
  while (node) {
    if (!node.visible) return false;
    if (node === root) break;
    node = node.parent;
  }
  return true;
}

function instanceCountForTriangles(mesh: THREE.InstancedMesh, allowedTriangles: number): number {
  const positions = mesh.geometry?.getAttribute('position');
  if (!positions) return 0;
  const perInstance = (mesh.geometry.index?.count ?? positions.count) / 3;
  return Math.floor(allowedTriangles / perInstance);
}

/**
 * Hide the smallest decorative meshes first to fit a measured scene tier.
 * Large silhouette pieces win, while raycast targets and interactive item
 * visuals can be excluded by the caller.
 */
export function trimToTriangleBudget(
  root: THREE.Object3D,
  budget: number,
  skip: (mesh: THREE.Mesh) => boolean = () => false,
): number {
  root.updateMatrixWorld(true);
  const candidates: Array<{ mesh: THREE.Mesh; triangles: number; priority: number }> = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry || skip(mesh) || !visibleInTree(mesh, root)) return;
    const material = mesh.material;
    const materials = Array.isArray(material) ? material : [material];
    if (materials.every((m) => !m || m.visible === false)) return;
    const triangles = meshTriangles(mesh);
    if (triangles <= 0) return;

    const bounds = new THREE.Box3().setFromObject(mesh);
    const size = bounds.getSize(new THREE.Vector3());
    const area = Math.max(size.x * size.y, size.y * size.z, size.x * size.z);
    // Break ties in favor of the piece with more coverage on screen.
    candidates.push({ mesh, triangles, priority: area + Math.sqrt(triangles) * 0.0001 });
  });

  candidates.sort((a, b) => b.priority - a.priority);
  let remaining = budget;
  for (const { mesh, triangles } of candidates) {
    if (triangles <= remaining) {
      remaining -= triangles;
      continue;
    }

    const instanced = mesh as THREE.InstancedMesh;
    if (instanced.isInstancedMesh) {
      const allowedCount = instanceCountForTriangles(instanced, remaining);
      if (allowedCount > 0 && allowedCount < instanced.count) {
        const ratio = allowedCount / instanced.count;
        compactInstances(instanced, ratio);
        remaining -= meshTriangles(instanced);
        continue;
      }
    }
    mesh.visible = false;
    mesh.userData.mobileLodHidden = true;
  }
  return budget - remaining;
}

/** Count currently visible mesh triangles, including instanced copies. */
export function countObjectTriangles(root: THREE.Object3D): number {
  let triangles = 0;
  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry || !visibleInTree(mesh, root)) return;
    const material = mesh.material;
    const materials = Array.isArray(material) ? material : [material];
    if (materials.every((m) => !m || m.visible === false)) return;
    triangles += meshTriangles(mesh);
  });
  return Math.round(triangles);
}

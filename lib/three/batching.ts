import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Static mesh batching (F-08): collapses same-material meshes inside a
 * subtree into a single merged mesh so the default scene fits the §5.1
 * draw-call budget. Call it at build time, before the first render —
 * replaced geometries were never uploaded, so no disposal is needed here
 * (the subtree's own dispose() sweep still releases the merged results).
 *
 * Skipped automatically: InstancedMeshes, multi-material meshes,
 * invisible (raycast-only) materials, meshes flagged with `userData.roomId`
 * / `userData.itemId` (per-item raycast targets), and anything the caller
 * lists in `skip` (animated handles such as smoke puffs and indicator
 * rings).
 */

interface MergeOptions {
  /** Extra per-mesh predicate — true ⇒ leave the mesh alone. */
  skip?: (mesh: THREE.Mesh) => boolean;
  /** Stamped onto every merged result (e.g. item raycast userData). */
  stamp?: Record<string, unknown>;
}

/**
 * Stable key describing everything that affects how a material renders.
 * `color` is deliberately EXCLUDED: per-part colors are baked into vertex
 * colors by `prepareGeometry`, so a whole wall set that differs only by
 * paint color collapses into one draw call (F-08).
 */
function materialFingerprint(m: THREE.Material): string {
  const anyM = m as unknown as Record<string, unknown>;
  const tex = (k: string) => {
    const t = anyM[k] as THREE.Texture | undefined;
    return t ? t.uuid : '-';
  };
  return JSON.stringify({
    type: m.type,
    emissive: (m as THREE.MeshStandardMaterial).emissive
      ? (m as THREE.MeshStandardMaterial).emissive.getHexString()
      : '',
    emissiveIntensity: anyM.emissiveIntensity ?? 0,
    roughness: anyM.roughness ?? null,
    metalness: anyM.metalness ?? null,
    clearcoat: anyM.clearcoat ?? null,
    side: m.side,
    transparent: m.transparent,
    opacity: m.opacity,
    depthWrite: m.depthWrite,
    depthTest: m.depthTest,
    flatShading: anyM.flatShading ?? false,
    alphaTest: m.alphaTest,
    map: tex('map'),
    normalMap: tex('normalMap'),
    roughnessMap: tex('roughnessMap'),
    metalnessMap: tex('metalnessMap'),
    emissiveMap: tex('emissiveMap'),
    aoMap: tex('aoMap'),
    alphaMap: tex('alphaMap'),
    bumpMap: tex('bumpMap'),
    envMap: tex('envMap'),
  });
}

/**
 * Clone + bake the mesh's root-relative transform, the material's base
 * color (as a vertex-color attribute — the merge material multiplies it
 * back), and the canonical attribute set (position/normal/uv/color,
 * non-indexed) so mergeGeometries can accept every bucket. Returns null
 * when the source already uses vertex colors (their attribute would have
 * to be preserved, not replaced).
 */
function prepareGeometry(
  mesh: THREE.Mesh,
  rootMatrixInv: THREE.Matrix4,
  bakeColor: boolean,
): THREE.BufferGeometry | null {
  const material = Array.isArray(mesh.material) ? null : mesh.material;
  if (material && material.vertexColors) return null;

  let geo = mesh.geometry.clone();
  if (geo.index) geo = geo.toNonIndexed();
  for (const name of Object.keys(geo.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') {
      geo.deleteAttribute(name);
    }
  }
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const count = geo.getAttribute('position').count;
  if (!geo.getAttribute('uv')) {
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  if (bakeColor) {
    // Bake the material's flat base color into vertices so differently
    // painted parts can share one material/draw call (F-08).
    const colorAttr = new Float32Array(count * 3);
    const c = material
      ? (material as THREE.MeshStandardMaterial).color
      : undefined;
    if (c) {
      for (let i = 0; i < count; i++) {
        colorAttr[i * 3] = c.r;
        colorAttr[i * 3 + 1] = c.g;
        colorAttr[i * 3 + 2] = c.b;
      }
    } else {
      colorAttr.fill(1);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colorAttr, 3));
  } else {
    geo.deleteAttribute('color');
  }
  geo.clearGroups();
  geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(rootMatrixInv, mesh.matrixWorld));
  return geo;
}

export function mergeStaticByMaterial(root: THREE.Group, opts: MergeOptions = {}): void {
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();

  const buckets = new Map<
    string,
    {
      mat: THREE.Material;
      meshes: THREE.Mesh[];
      geos: THREE.BufferGeometry[];
      bakeColor: boolean;
    }
  >();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if ((mesh as THREE.InstancedMesh).isInstancedMesh) return;
    if (Array.isArray(mesh.material)) return;
    const mat = mesh.material;
    if (!mat || mat.visible === false) return; // raycast-only helpers
    if (opts.skip?.(mesh)) return;
    if (!mesh.geometry?.getAttribute('position')) return;

    const key = materialFingerprint(mat);
    let bucket = buckets.get(key);
    if (!bucket) {
      // Emissive materials (window glow) are animated through their live
      // material reference by the lighting effects — reuse the source
      // material in place, un-mutated (no color bake). Everything else
      // gets a private clone with the base color moved to vertices.
      const std = mat as THREE.MeshStandardMaterial;
      const emissiveLive =
        !!std.emissive && std.emissive.getHex?.() !== 0 && (std.emissiveIntensity ?? 0) > 0;
      let mergedMat: THREE.Material;
      if (emissiveLive) {
        mergedMat = mat;
      } else {
        mergedMat = mat.clone();
        if ((mergedMat as THREE.MeshStandardMaterial).color) {
          (mergedMat as THREE.MeshStandardMaterial).color.set('#ffffff');
        }
        mergedMat.vertexColors = true;
      }
      bucket = { mat: mergedMat, meshes: [], geos: [], bakeColor: !emissiveLive };
      buckets.set(key, bucket);
    }
    const prepared = prepareGeometry(mesh, rootInv, bucket.bakeColor);
    if (!prepared) return;
    bucket.meshes.push(mesh);
    bucket.geos.push(prepared);
  });

  for (const bucket of buckets.values()) {
    // Single-mesh buckets gain nothing — keep the original mesh.
    if (bucket.meshes.length < 2) continue;
    const mergedGeo = mergeGeometries(bucket.geos, false);
    if (!mergedGeo) continue; // attribute mismatch — degrade to originals

    const first = bucket.meshes[0];
    const merged = new THREE.Mesh(mergedGeo, bucket.mat);
    merged.name = `merged-${first.name || 'mesh'}`;
    merged.castShadow = bucket.meshes.some((m) => m.castShadow);
    merged.receiveShadow = bucket.meshes.some((m) => m.receiveShadow);
    if (opts.stamp) merged.userData = { ...opts.stamp };
    for (const m of bucket.meshes) m.removeFromParent();
    root.add(merged);
    // Prepared clones are discarded with this function; originals that are
    // still referenced elsewhere (shared geometries) keep living, unique
    // ones were never GPU-uploaded (pre-render build time).
    for (const g of bucket.geos) g.dispose();
  }
}

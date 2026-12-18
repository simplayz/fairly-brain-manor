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
 * invisible objects/materials, meshes flagged with `userData.roomId`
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
    if (hasInvisibleAncestor(mesh, root)) return;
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

interface MobileMergeOptions {
  /** Extra per-mesh predicate — true leaves the mesh unmerged. */
  skip?: (mesh: THREE.Mesh) => boolean;
  /** Stamped onto merged results, e.g. item raycast metadata. */
  stamp?: Record<string, unknown>;
  /** Low-priority prop glow can be folded into its vertex color on mobile. */
  flattenEmissive?: boolean;
}

interface MobileBucket {
  material: THREE.Material;
  sources: THREE.Mesh[];
  geometries: THREE.BufferGeometry[];
  sawInstanced: boolean;
}

function hasInvisibleAncestor(mesh: THREE.Object3D, root: THREE.Object3D): boolean {
  let node: THREE.Object3D | null = mesh;
  while (node) {
    if (!node.visible) return true;
    if (node === root) return false;
    node = node.parent;
  }
  return true;
}

function hasTexture(material: THREE.Material): boolean {
  const anyMaterial = material as unknown as Record<string, unknown>;
  const textureSlots = [
    'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap',
    'aoMap', 'alphaMap', 'bumpMap', 'envMap', 'lightMap',
  ];
  return textureSlots.some((slot) => !!anyMaterial[slot]);
}

function hasEmissive(material: THREE.Material): boolean {
  const standard = material as THREE.MeshStandardMaterial;
  return !!standard.emissive && standard.emissive.getHex?.() !== 0 &&
    (standard.emissiveIntensity ?? 0) > 0;
}

function mobileBucketKey(material: THREE.Material, flattenEmissive = false): string {
  // Most prop and trim surfaces only differ by paint color. Baking those
  // colors into vertices lets the low-detail tier use a single matte batch
  // per scene group, while textured, emissive, transparent, and unlit pieces
  // retain their material behavior.
  const isMatteOpaque =
    (material.type === 'MeshStandardMaterial' || material.type === 'MeshPhysicalMaterial') &&
    !material.transparent && material.opacity === 1 &&
    !hasTexture(material) && (flattenEmissive || !hasEmissive(material));
  if (isMatteOpaque) return 'mobile-matte-vertex-color';
  return `mobile-material:${materialFingerprint(material)}`;
}

function prepareMobileGeometry(
  mesh: THREE.Mesh,
  transform: THREE.Matrix4,
  instanceColor?: THREE.Color,
): THREE.BufferGeometry | null {
  const material = Array.isArray(mesh.material) ? null : mesh.material;
  if (!material || !mesh.geometry?.getAttribute('position')) return null;

  let geometry = mesh.geometry.clone();
  if (geometry.index) geometry = geometry.toNonIndexed();
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  const vertexColor = geometry.getAttribute('color');
  for (const name of Object.keys(geometry.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv' && name !== 'color') {
      geometry.deleteAttribute(name);
    }
  }
  if (!normal) geometry.computeVertexNormals();
  if (!uv) geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(position.count * 2), 2));

  const baseColor = (material as THREE.MeshStandardMaterial).color ?? new THREE.Color(1, 1, 1);
  const useVertexColor = material.vertexColors && !!vertexColor;
  const bakedColor = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const r = useVertexColor ? vertexColor!.getX(i) : 1;
    const g = useVertexColor ? vertexColor!.getY(i) : 1;
    const b = useVertexColor ? vertexColor!.getZ(i) : 1;
    bakedColor[i * 3] = baseColor.r * (instanceColor?.r ?? 1) * r;
    bakedColor[i * 3 + 1] = baseColor.g * (instanceColor?.g ?? 1) * g;
    bakedColor[i * 3 + 2] = baseColor.b * (instanceColor?.b ?? 1) * b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(bakedColor, 3));
  geometry.clearGroups();
  geometry.applyMatrix4(transform);
  return geometry;
}

/**
 * Mobile-only static batching. It expands selected instanced meshes into
 * vertex-colored geometry and collapses matte color variants into one batch,
 * while retaining textured / emissive / transparent materials. The desktop
 * pass stays unchanged; item roots remain separate so touch editing can still
 * patch their transforms in place.
 */
export function mergeMobileStaticByMaterial(
  root: THREE.Group,
  opts: MobileMergeOptions = {},
): Map<THREE.Material, THREE.Material> {
  root.updateMatrixWorld(true);
  const rootInverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map<string, MobileBucket>();
  const materialMap = new Map<THREE.Material, THREE.Material>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry || Array.isArray(mesh.material)) return;
    if (hasInvisibleAncestor(mesh, root) || opts.skip?.(mesh)) return;
    const material = mesh.material;
    if (!material || material.visible === false || !mesh.geometry.getAttribute('position')) return;

    const key = mobileBucketKey(material, opts.flattenEmissive);
    let bucket = buckets.get(key);
    if (!bucket) {
      let outputMaterial: THREE.Material;
      if (key === 'mobile-matte-vertex-color') {
        outputMaterial = new THREE.MeshStandardMaterial({
          color: '#ffffff',
          vertexColors: true,
          roughness: 0.82,
          metalness: 0.03,
          side: THREE.DoubleSide,
        });
      } else {
        outputMaterial = material.clone();
        const color = (outputMaterial as THREE.MeshStandardMaterial).color;
        if (color) color.set('#ffffff');
        outputMaterial.vertexColors = true;
      }
      bucket = {
        material: outputMaterial,
        sources: [],
        geometries: [],
        sawInstanced: false,
      };
      buckets.set(key, bucket);
    }

    const instanced = mesh as THREE.InstancedMesh;
    if (instanced.isInstancedMesh) {
      bucket.sawInstanced = true;
      const instanceMatrix = new THREE.Matrix4();
      const worldMatrix = new THREE.Matrix4();
      const color = new THREE.Color(1, 1, 1);
      const sourceHasColor = !!instanced.instanceColor;
      for (let i = 0; i < instanced.count; i++) {
        instanced.getMatrixAt(i, instanceMatrix);
        worldMatrix.multiplyMatrices(rootInverse, instanced.matrixWorld).multiply(instanceMatrix);
        if (sourceHasColor) instanced.getColorAt(i, color);
        const prepared = prepareMobileGeometry(mesh, worldMatrix, sourceHasColor ? color : undefined);
        if (prepared) bucket.geometries.push(prepared);
      }
    } else {
      const transform = new THREE.Matrix4().multiplyMatrices(rootInverse, mesh.matrixWorld);
      const prepared = prepareMobileGeometry(mesh, transform);
      if (prepared) bucket.geometries.push(prepared);
    }
    bucket.sources.push(mesh);
  });

  for (const bucket of buckets.values()) {
    const mergedGeometry = mergeGeometries(bucket.geometries, false);
    if (!mergedGeometry) {
      bucket.geometries.forEach((geometry) => geometry.dispose());
      bucket.material.dispose();
      continue;
    }
    // A single ordinary mesh can stay as-is. An InstancedMesh still needs
    // expansion so its instance colors/matrices are baked into the batch.
    if (bucket.sources.length < 2 && !bucket.sawInstanced) {
      mergedGeometry.dispose();
      bucket.material.dispose();
      continue;
    }

    const first = bucket.sources[0];
    const merged = new THREE.Mesh(mergedGeometry, bucket.material);
    merged.name = `mobile-merged-${first.name || 'mesh'}`;
    merged.castShadow = bucket.sources.some((mesh) => mesh.castShadow);
    merged.receiveShadow = bucket.sources.some((mesh) => mesh.receiveShadow);
    if (opts.stamp) merged.userData = { ...opts.stamp };
    for (const source of bucket.sources) {
      if (!Array.isArray(source.material)) materialMap.set(source.material, bucket.material);
      source.removeFromParent();
    }
    root.add(merged);
    bucket.geometries.forEach((geometry) => geometry.dispose());
  }
  return materialMap;
}

import * as THREE from 'three';
import { RoomItem } from '../types';
import {
  createFivePetalFlowerGeometry,
  createMushroomCapGeometry,
  createSculptedLeafGeometry,
  roundedBox,
} from './geometry-helpers';

const BOOK_PALETTE = [
  '#b86b66',
  '#7b946c',
  '#c9a25e',
  '#6e869c',
  '#9c7d96',
  '#c4875e',
  '#dfd2b8',
  '#7e6659',
];

function stdMat(
  color: string | number,
  roughness = 0.72,
  metalness = 0.04,
  emissive?: string | number,
  emissiveIntensity = 0,
): THREE.MeshStandardMaterial {
  // F-08: quantized PBR params for opaque props. The per-call
  // roughness/metalness variants were visually indistinguishable at prop
  // scale but blocked same-material batching — every opaque part now
  // shares one shader program and merges to one draw call per item
  // (colors bake into vertices). Emissive parts stay distinct.
  void roughness;
  void metalness;
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.75,
    metalness: 0.03,
    ...(emissive !== undefined
      ? { emissive: new THREE.Color(emissive), emissiveIntensity }
      : {}),
  });
}

function addShadowFlag(obj: THREE.Object3D, cast = true, receive = true) {
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}

/** Unit box scaled per instance — shared by instanced books & spine bands (F-08). */
const UNIT_BOX_GEO = new THREE.BoxGeometry(1, 1, 1);

const _sharedLeafGeo = (() => {
  try {
    return createSculptedLeafGeometry(0.28, 0.16);
  } catch {
    return null;
  }
})();

const _sharedFlowerGeo = (() => {
  try {
    return createFivePetalFlowerGeometry(0.065);
  } catch {
    return null;
  }
})();

/**
 * Builds a richly sculpted, high-triangle storybook furniture prop pivoted flush at bottom-center (y=0).
 */
export function buildFurnitureItem(
  item: RoomItem,
  contactShadowTex: THREE.Texture,
): THREE.Group {
  const group = new THREE.Group();
  group.name = `item-${item.id}`;
  group.userData = { itemId: item.id, roomId: item.roomId, itemType: item.type };

  const primary = item.primaryColor || '#8d6240';
  const accent = item.accentColor || '#e5d4b6';

  const woodMat = stdMat(primary, 0.72, 0.04);
  const darkWoodMat = stdMat('#5f3e27', 0.8, 0.03);
  const accentMat = stdMat(accent, 0.62, 0.08);
  const brassMat = new THREE.MeshPhysicalMaterial({
    color: '#cca156',
    roughness: 0.75,
    metalness: 0.03,
    clearcoat: 0.35,
  });
  const paperMat = stdMat('#f6efe0', 0.88, 0.0);

  switch (item.type) {
    case 'bookshelf': {
      // Paneled back + beveled side stiles + crown molding + bun feet + books + potion jars
      const back = new THREE.Mesh(roundedBox(1.5, 2.08, 0.08, 0.018, 1), darkWoodMat);
      back.position.set(0, 1.08, -0.18);
      group.add(back);

      for (const sx of [-0.72, 0.72]) {
        const side = new THREE.Mesh(roundedBox(0.11, 2.1, 0.44, 0.025, 1), woodMat);
        side.position.set(sx, 1.08, 0);
        group.add(side);
        // Decorative fluted molding rib
        const rib = new THREE.Mesh(roundedBox(0.05, 1.92, 0.05, 0.015, 1), darkWoodMat);
        rib.position.set(sx, 1.08, 0.22);
        group.add(rib);
      }

      const cornice = new THREE.Mesh(roundedBox(1.68, 0.14, 0.54, 0.035, 1), woodMat);
      cornice.position.set(0, 2.16, 0.02);
      group.add(cornice);
      const upperTrim = new THREE.Mesh(roundedBox(1.58, 0.06, 0.48, 0.018, 1), darkWoodMat);
      upperTrim.position.set(0, 2.07, 0.02);
      group.add(upperTrim);

      const base = new THREE.Mesh(roundedBox(1.6, 0.14, 0.48, 0.03, 1), woodMat);
      base.position.set(0, 0.12, 0.01);
      group.add(base);
      for (const fx of [-0.66, 0.66]) {
        for (const fz of [-0.15, 0.16]) {
          const foot = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 10), darkWoodMat);
          foot.position.set(fx, 0.05, fz);
          foot.scale.set(1.1, 0.75, 1.1);
          group.add(foot);
        }
      }

      const shelfYs = [0.54, 1.0, 1.46, 1.88];
      for (let r = 0; r < shelfYs.length; r++) {
        const sy = shelfYs[r];
        const shelf = new THREE.Mesh(roundedBox(1.42, 0.058, 0.39, 0.015, 1), woodMat);
        shelf.position.set(0, sy, 0);
        group.add(shelf);

        if (r < 3) {
          let bx = -0.62;
          let idx = r * 11;
          // F-08: batch every book and spine band of this shelf into one
          // InstancedMesh each — ~45 meshes / 10k+ tris per bookshelf
          // becomes 2 draw calls with 12-tris unit boxes.
          const dummy = new THREE.Object3D();
          const bookMatrices: THREE.Matrix4[] = [];
          const bookColors: THREE.Color[] = [];
          const bandMatrices: THREE.Matrix4[] = [];
          const tmpCol = new THREE.Color();
          while (bx < 0.54) {
            const bw = 0.068 + ((idx * 17) % 5) * 0.014;
            const bh = 0.24 + ((idx * 13) % 4) * 0.038;
            const bd = 0.25 + ((idx * 7) % 3) * 0.025;
            const col = idx % 5 === 0 ? accent : BOOK_PALETTE[idx % BOOK_PALETTE.length];
            const px = bx + bw / 2;
            const py = sy + 0.03 + bh / 2;
            const pz = 0.02 + (idx % 3) * 0.01;
            const rz = idx % 9 === 0 ? 0.14 : 0;
            dummy.position.set(px, py, pz);
            dummy.rotation.set(0, 0, rz);
            dummy.scale.set(bw, bh, bd);
            dummy.updateMatrix();
            bookMatrices.push(dummy.matrix.clone());
            bookColors.push(tmpCol.set(col).clone());
            // Gold spine band accent
            if (idx % 3 === 0) {
              dummy.position.set(px, py + bh * 0.22, pz + bd / 2);
              dummy.rotation.set(0, 0, rz);
              dummy.scale.set(bw + 0.004, 0.024, 0.02);
              dummy.updateMatrix();
              bandMatrices.push(dummy.matrix.clone());
            }
            bx += bw + 0.018;
            idx++;
          }
          if (bookMatrices.length > 0) {
            const bookMat = new THREE.MeshStandardMaterial({
              color: '#ffffff',
              roughness: 0.75,
              metalness: 0.03,
            });
            const books = new THREE.InstancedMesh(
              UNIT_BOX_GEO,
              bookMat,
              bookMatrices.length,
            );
            bookMatrices.forEach((m, i) => {
              books.setMatrixAt(i, m);
              books.setColorAt(i, bookColors[i]);
            });
            books.instanceMatrix.needsUpdate = true;
            if (books.instanceColor) books.instanceColor.needsUpdate = true;
            books.castShadow = true;
            books.receiveShadow = true;
            group.add(books);
          }
          if (bandMatrices.length > 0) {
            // Plain meshes (not instanced): the item merge pass folds them
            // into the brass draw call — one fewer call per shelf (F-08).
            for (const m of bandMatrices) {
              const band = new THREE.Mesh(UNIT_BOX_GEO, brassMat);
              band.applyMatrix4(m);
              band.castShadow = true;
              band.receiveShadow = true;
              group.add(band);
            }
          }
        }
      }
      // Top-shelf glowing apothecary jars & rolled scrolls
      for (const [jx, col] of [
        [-0.42, '#f5d278'],
        [-0.2, '#a7d6d2'],
        [0.02, '#e8a6b0'],
      ] as const) {
        const jarPts = [
          new THREE.Vector2(0, 0),
          new THREE.Vector2(0.075, 0),
          new THREE.Vector2(0.088, 0.06),
          new THREE.Vector2(0.065, 0.14),
          new THREE.Vector2(0.04, 0.18),
          new THREE.Vector2(0.048, 0.22),
          new THREE.Vector2(0, 0.22),
        ];
        const jar = new THREE.Mesh(
          new THREE.LatheGeometry(jarPts, 12),
          new THREE.MeshPhysicalMaterial({
            color: col,
            // Unified glow: the three jars batch into one draw call while
            // their diffuse colors still differ (F-08).
            emissive: '#ffd9a0',
            emissiveIntensity: 0.6,
            roughness: 0.18,
            metalness: 0.05,
            clearcoat: 1,
          }),
        );
        jar.position.set(jx, 1.91, 0.02);
        group.add(jar);
      }
      const stack1 = new THREE.Mesh(roundedBox(0.28, 0.065, 0.22, 0.012, 1), accentMat);
      stack1.position.set(0.36, 1.94, 0.02);
      const stack2 = new THREE.Mesh(roundedBox(0.24, 0.058, 0.19, 0.012, 1), stdMat('#7b946c', 0.78));
      stack2.position.set(0.35, 2.0, 0.01);
      stack2.rotation.y = 0.25;
      group.add(stack1, stack2);
      break;
    }

    case 'scroll_rack': {
      const body = new THREE.Mesh(roundedBox(1.36, 1.72, 0.42, 0.03, 1), woodMat);
      body.position.set(0, 0.88, 0);
      group.add(body);
      const top = new THREE.Mesh(roundedBox(1.48, 0.12, 0.5, 0.03, 1), woodMat);
      top.position.set(0, 1.78, 0);
      group.add(top);
      // Pigeonhole dividers + hollow-looking rolled scrolls with gold wax ribbons
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 4; c++) {
          const sx = -0.44 + c * 0.29;
          const sy = 0.46 + r * 0.46;
          const recess = new THREE.Mesh(roundedBox(0.24, 0.32, 0.08, 0.01, 1), darkWoodMat);
          recess.position.set(sx, sy, 0.18);
          group.add(recess);
          const scroll = new THREE.Mesh(
            new THREE.CylinderGeometry(0.056, 0.056, 0.36, 18),
            r === 1 && c % 2 === 0 ? accentMat : paperMat,
          );
          scroll.rotation.x = Math.PI / 2;
          scroll.position.set(sx, sy - 0.02, 0.14 + (c % 2) * 0.03);
          group.add(scroll);
          const ribbon = new THREE.Mesh(
            new THREE.TorusGeometry(0.058, 0.012, 10, 20),
            stdMat('#b8686d', 0.65),
          );
          ribbon.position.set(sx, sy - 0.02, 0.23 + (c % 2) * 0.03);
          group.add(ribbon);
          const wax = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), brassMat);
          wax.position.set(sx, sy + 0.04, 0.25 + (c % 2) * 0.03);
          group.add(wax);
        }
      }
      break;
    }

    case 'worktable': {
      const top = new THREE.Mesh(roundedBox(1.94, 0.12, 1.1, 0.035, 1), woodMat);
      top.position.set(0, 0.83, 0);
      group.add(top);

      // Drawer apron + brass pulls
      const skirt = new THREE.Mesh(roundedBox(1.72, 0.15, 0.86, 0.02, 1), darkWoodMat);
      skirt.position.set(0, 0.71, 0);
      group.add(skirt);
      for (const dx of [-0.45, 0.45]) {
        const pull = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.01, 8, 16), brassMat);
        pull.position.set(dx, 0.7, 0.44);
        group.add(pull);
      }

      // Turned Lathe legs
      const legPts = [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.068, 0),
        new THREE.Vector2(0.048, 0.14),
        new THREE.Vector2(0.072, 0.34),
        new THREE.Vector2(0.046, 0.56),
        new THREE.Vector2(0.065, 0.78),
        new THREE.Vector2(0, 0.78),
      ];
      const legGeo = new THREE.LatheGeometry(legPts, 16);
      for (const lx of [-0.8, 0.8]) {
        for (const lz of [-0.4, 0.4]) {
          const leg = new THREE.Mesh(legGeo, woodMat);
          leg.position.set(lx, 0, lz);
          group.add(leg);
        }
      }
      const stretcher = new THREE.Mesh(roundedBox(1.6, 0.07, 0.09, 0.02, 1), woodMat);
      stretcher.position.set(0, 0.24, 0);
      group.add(stretcher);

      // Layered parchment maps, curled scroll, brass inkwell, feathered quill, candlestick
      const parchment = new THREE.Mesh(roundedBox(0.7, 0.018, 0.5, 0.006, 1), paperMat);
      parchment.position.set(-0.18, 0.9, 0.08);
      parchment.rotation.y = 0.08;
      group.add(parchment);

      const scrollCurl = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.52, 16), accentMat);
      scrollCurl.rotation.x = Math.PI / 2;
      scrollCurl.rotation.z = 0.12;
      scrollCurl.position.set(-0.54, 0.93, 0.12);
      group.add(scrollCurl);

      const inkPts = [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.065, 0),
        new THREE.Vector2(0.075, 0.06),
        new THREE.Vector2(0.04, 0.11),
        new THREE.Vector2(0.045, 0.13),
        new THREE.Vector2(0, 0.13),
      ];
      const inkwell = new THREE.Mesh(
        new THREE.LatheGeometry(inkPts, 18),
        new THREE.MeshPhysicalMaterial({ color: '#384050', roughness: 0.18, clearcoat: 1 }),
      );
      inkwell.position.set(0.36, 0.89, -0.16);
      group.add(inkwell);

      const quillCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.36, 0.98, -0.16),
        new THREE.Vector3(0.45, 1.14, -0.17),
        new THREE.Vector3(0.54, 1.28, -0.18),
      ]);
      const quill = new THREE.Mesh(
        new THREE.TubeGeometry(quillCurve, 12, 0.016, 8, false),
        accentMat,
      );
      group.add(quill);

      // Ornate brass candle holder
      const holder = new THREE.Mesh(
        new THREE.LatheGeometry(
          [
            new THREE.Vector2(0, 0),
            new THREE.Vector2(0.085, 0),
            new THREE.Vector2(0.075, 0.03),
            new THREE.Vector2(0.025, 0.08),
            new THREE.Vector2(0.055, 0.12),
            new THREE.Vector2(0, 0.12),
          ],
          18,
        ),
        brassMat,
      );
      holder.position.set(0.68, 0.89, 0.24);
      group.add(holder);
      const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.19, 14), paperMat);
      candle.position.set(0.68, 1.05, 0.24);
      group.add(candle);
      const flame = new THREE.Mesh(
        new THREE.SphereGeometry(0.042, 12, 10),
        stdMat('#ffe596', 0.18, 0, '#ffae3b', 1.65),
      );
      flame.scale.set(0.7, 1.45, 0.7);
      flame.position.set(0.68, 1.19, 0.24);
      group.add(flame);

      // Small teacup & stacked books
      const book1 = new THREE.Mesh(roundedBox(0.36, 0.075, 0.28, 0.014, 1), stdMat('#b47579', 0.78));
      book1.position.set(-0.62, 0.928, -0.2);
      book1.rotation.y = -0.25;
      group.add(book1);
      const book2 = new THREE.Mesh(roundedBox(0.3, 0.06, 0.22, 0.012, 1), stdMat('#78946b', 0.78));
      book2.position.set(-0.6, 0.992, -0.2);
      book2.rotation.y = -0.1;
      group.add(book2);
      break;
    }

    case 'round_table': {
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.74, 0.095, 32), woodMat);
      top.position.set(0, 0.78, 0);
      group.add(top);
      const bevelRim = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.035, 12, 36), darkWoodMat);
      bevelRim.rotation.x = Math.PI / 2;
      bevelRim.position.set(0, 0.765, 0);
      group.add(bevelRim);

      const pts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.45, 0.0),
        new THREE.Vector2(0.4, 0.09),
        new THREE.Vector2(0.15, 0.19),
        new THREE.Vector2(0.2, 0.41),
        new THREE.Vector2(0.11, 0.62),
        new THREE.Vector2(0.32, 0.74),
        new THREE.Vector2(0.0, 0.74),
      ];
      group.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 28), woodMat));

      // Cloth doily, open book, teapot with curved spout & handle
      const doily = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.016, 24), paperMat);
      doily.position.set(0, 0.835, 0);
      group.add(doily);

      const teapot = new THREE.Mesh(
        new THREE.LatheGeometry(
          [
            new THREE.Vector2(0, 0),
            new THREE.Vector2(0.085, 0),
            new THREE.Vector2(0.135, 0.075),
            new THREE.Vector2(0.115, 0.15),
            new THREE.Vector2(0.068, 0.18),
            new THREE.Vector2(0.025, 0.21),
            new THREE.Vector2(0, 0.22),
          ],
          20,
        ),
        accentMat,
      );
      teapot.position.set(0.18, 0.84, -0.1);
      group.add(teapot);
      const spout = new THREE.Mesh(
        new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3([
            new THREE.Vector3(0.29, 0.9, -0.1),
            new THREE.Vector3(0.35, 0.96, -0.1),
            new THREE.Vector3(0.38, 1.0, -0.1),
          ]),
          10,
          0.018,
          8,
          false,
        ),
        accentMat,
      );
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.014, 8, 16, Math.PI * 1.4), accentMat);
      handle.position.set(0.06, 0.93, -0.1);
      handle.rotation.z = Math.PI * 0.45;
      group.add(spout, handle);

      const bk = new THREE.Mesh(roundedBox(0.34, 0.055, 0.25, 0.012, 1), stdMat('#7c966d', 0.78));
      bk.position.set(-0.2, 0.86, 0.18);
      bk.rotation.y = 0.25;
      group.add(bk);
      break;
    }

    case 'sofa': {
      // Sculpted wood-framed amber daybed with turned legs, tufted mattress & two golden pillows
      const bedFrame = new THREE.Mesh(roundedBox(1.86, 0.16, 0.94, 0.03, 1), darkWoodMat);
      bedFrame.position.set(0, 0.24, 0);
      group.add(bedFrame);

      const frontRail = new THREE.Mesh(roundedBox(1.82, 0.075, 0.06, 0.015, 1), stdMat('#9c6e45', 0.72));
      frontRail.position.set(0, 0.21, 0.46);
      group.add(frontRail);

      const footPts = [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.042, 0),
        new THREE.Vector2(0.062, 0.08),
        new THREE.Vector2(0.045, 0.14),
        new THREE.Vector2(0.058, 0.2),
        new THREE.Vector2(0, 0.2),
      ];
      const footGeo = new THREE.LatheGeometry(footPts, 16);
      for (const lx of [-0.82, 0.82]) {
        for (const lz of [-0.36, 0.36]) {
          const leg = new THREE.Mesh(footGeo, darkWoodMat);
          leg.position.set(lx, 0, lz);
          group.add(leg);
        }
      }

      // Low carved wooden back & curved side arm rails
      const backWood = new THREE.Mesh(roundedBox(1.84, 0.56, 0.1, 0.035, 1), darkWoodMat);
      backWood.position.set(0, 0.58, -0.43);
      group.add(backWood);
      const backCap = new THREE.Mesh(roundedBox(1.92, 0.09, 0.14, 0.03, 1), stdMat('#9e7048', 0.7));
      backCap.position.set(0, 0.88, -0.43);
      group.add(backCap);

      for (const ax of [-0.88, 0.88]) {
        const armSide = new THREE.Mesh(roundedBox(0.11, 0.42, 0.9, 0.035, 1), darkWoodMat);
        armSide.position.set(ax, 0.5, 0);
        group.add(armSide);
        const armCap = new THREE.Mesh(roundedBox(0.14, 0.075, 0.94, 0.03, 1), stdMat('#9e7048', 0.7));
        armCap.position.set(ax, 0.72, 0);
        group.add(armCap);
      }

      // Plump quilted mustard/amber mattress cushion with subtle front piping & tuft dimples
      const mattress = new THREE.Mesh(roundedBox(1.66, 0.24, 0.82, 0.08, 4), woodMat);
      mattress.position.set(0, 0.43, 0.02);
      group.add(mattress);

      const tuftMat = stdMat('#b88b3a', 0.85);
      for (const tx of [-0.46, 0, 0.46]) {
        for (const tz of [-0.14, 0.18]) {
          const button = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), tuftMat);
          button.scale.set(1, 0.45, 1);
          button.position.set(tx, 0.548, tz);
          group.add(button);
        }
      }

      // Oversized golden-ochre pillows leaning against left head/back corner + soft accent cushion
      const pillowMat = stdMat('#e4be63', 0.86);
      const pillowL = new THREE.Mesh(roundedBox(0.46, 0.42, 0.18, 0.075, 4), pillowMat);
      pillowL.position.set(-0.56, 0.74, -0.14);
      pillowL.rotation.set(-0.22, 0.42, 0.22);
      group.add(pillowL);
      const pillowM = new THREE.Mesh(roundedBox(0.44, 0.4, 0.17, 0.07, 4), woodMat);
      pillowM.position.set(-0.18, 0.73, -0.24);
      pillowM.rotation.set(-0.18, 0.12, 0.08);
      group.add(pillowM);
      const pillowR = new THREE.Mesh(roundedBox(0.38, 0.34, 0.16, 0.065, 4), accentMat);
      pillowR.position.set(0.46, 0.7, -0.22);
      pillowR.rotation.set(-0.16, -0.26, -0.14);
      group.add(pillowR);

      // Soft woven throw folded gently over the right front corner
      const throwDrape = new THREE.Mesh(roundedBox(0.44, 0.07, 0.48, 0.025, 1), stdMat('#c89c4c', 0.92));
      throwDrape.position.set(0.54, 0.56, 0.22);
      throwDrape.rotation.y = -0.16;
      group.add(throwDrape);
      const throwLip = new THREE.Mesh(roundedBox(0.42, 0.2, 0.065, 0.022, 1), stdMat('#c89c4c', 0.92));
      throwLip.position.set(0.55, 0.46, 0.44);
      throwLip.rotation.y = -0.16;
      group.add(throwLip);
      break;
    }

    case 'chair': {
      const seat = new THREE.Mesh(roundedBox(0.58, 0.085, 0.54, 0.025, 1), accentMat);
      seat.position.set(0, 0.46, 0);
      group.add(seat);
      const cushion = new THREE.Mesh(roundedBox(0.52, 0.09, 0.48, 0.038, 1), woodMat);
      cushion.position.set(0, 0.525, 0);
      group.add(cushion);
      for (const lx of [-0.22, 0.22]) {
        for (const lz of [-0.2, 0.2]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.024, 0.46, 14), accentMat);
          leg.position.set(lx, 0.23, lz);
          group.add(leg);
        }
      }
      const back = new THREE.Mesh(roundedBox(0.54, 0.52, 0.11, 0.045, 1), woodMat);
      back.position.set(0, 0.84, 0.22);
      back.rotation.x = 0.08;
      group.add(back);
      break;
    }

    case 'stool': {
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.23, 0.08, 24), accentMat);
      top.position.set(0, 0.48, 0);
      group.add(top);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.025, 10, 24), accentMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(0, 0.49, 0);
      group.add(rim);
      for (let i = 0; i < 3; i++) {
        const ang = (i * Math.PI * 2) / 3;
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.022, 0.5, 12), woodMat);
        leg.position.set(Math.cos(ang) * 0.14, 0.24, Math.sin(ang) * 0.14);
        leg.rotation.z = Math.cos(ang) * 0.14;
        leg.rotation.x = -Math.sin(ang) * 0.14;
        group.add(leg);
      }
      break;
    }

    case 'tea_table': {
      // Rustic low rectangular storybook coffee table packed with books & teacup
      const top = new THREE.Mesh(roundedBox(1.16, 0.085, 0.72, 0.025, 1), woodMat);
      top.position.set(0, 0.48, 0);
      group.add(top);
      const apron = new THREE.Mesh(roundedBox(1.0, 0.1, 0.58, 0.015, 1), darkWoodMat);
      apron.position.set(0, 0.4, 0);
      group.add(apron);
      const legPts = [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.04, 0),
        new THREE.Vector2(0.056, 0.1),
        new THREE.Vector2(0.038, 0.24),
        new THREE.Vector2(0.052, 0.42),
        new THREE.Vector2(0, 0.42),
      ];
      const legGeo = new THREE.LatheGeometry(legPts, 14);
      for (const lx of [-0.46, 0.46]) {
        for (const lz of [-0.25, 0.25]) {
          const leg = new THREE.Mesh(legGeo, darkWoodMat);
          leg.position.set(lx, 0, lz);
          group.add(leg);
        }
      }
      // Stacked hardcover books on left-center
      const bk1 = new THREE.Mesh(roundedBox(0.36, 0.068, 0.27, 0.012, 1), stdMat('#8e646e', 0.78));
      bk1.position.set(-0.18, 0.556, 0.02);
      bk1.rotation.y = 0.18;
      group.add(bk1);
      const bk2 = new THREE.Mesh(roundedBox(0.3, 0.056, 0.22, 0.01, 1), stdMat('#d4cab4', 0.84));
      bk2.position.set(-0.16, 0.618, 0.01);
      bk2.rotation.y = 0.34;
      group.add(bk2);
      const bk3 = new THREE.Mesh(roundedBox(0.24, 0.048, 0.18, 0.008, 1), stdMat('#6f8563', 0.8));
      bk3.position.set(-0.17, 0.67, 0.02);
      bk3.rotation.y = 0.12;
      group.add(bk3);

      // Small wooden tray + ceramic saucer/cup + brass spoon/bud vase on right
      const tray = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.16, 0.024, 20), darkWoodMat);
      tray.position.set(0.28, 0.534, -0.02);
      group.add(tray);
      const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.068, 0.018, 18), accentMat);
      saucer.position.set(0.26, 0.552, 0.02);
      group.add(saucer);
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.044, 0.075, 18), accentMat);
      cup.position.set(0.26, 0.59, 0.02);
      group.add(cup);
      const budVase = new THREE.Mesh(
        new THREE.LatheGeometry(
          [
            new THREE.Vector2(0, 0),
            new THREE.Vector2(0.052, 0),
            new THREE.Vector2(0.068, 0.055),
            new THREE.Vector2(0.036, 0.11),
            new THREE.Vector2(0.044, 0.14),
            new THREE.Vector2(0, 0.14),
          ],
          16,
        ),
        stdMat('#c89c78', 0.62),
      );
      budVase.position.set(0.36, 0.546, -0.1);
      group.add(budVase);
      break;
    }

    case 'chest': {
      const base = new THREE.Mesh(roundedBox(0.96, 0.48, 0.6, 0.035, 1), woodMat);
      base.position.set(0, 0.24, 0);
      group.add(base);
      const lid = new THREE.Mesh(
        new THREE.CylinderGeometry(0.3, 0.3, 0.96, 24, 1, false, 0, Math.PI),
        woodMat,
      );
      lid.rotation.z = Math.PI / 2;
      lid.position.set(0, 0.48, 0);
      group.add(lid);
      for (const sx of [-0.32, 0.32]) {
        const strap = new THREE.Mesh(roundedBox(0.065, 0.5, 0.63, 0.012, 1), brassMat);
        strap.position.set(sx, 0.25, 0);
        group.add(strap);
      }
      const lock = new THREE.Mesh(roundedBox(0.15, 0.16, 0.07, 0.02, 1), brassMat);
      lock.position.set(0, 0.39, 0.3);
      group.add(lock);
      break;
    }

    case 'easel': {
      for (const lx of [-0.28, 0.28]) {
        const leg = new THREE.Mesh(roundedBox(0.06, 1.72, 0.06, 0.015, 1), woodMat);
        leg.position.set(lx, 0.84, 0.06);
        leg.rotation.x = -0.14;
        group.add(leg);
      }
      const backLeg = new THREE.Mesh(roundedBox(0.06, 1.62, 0.06, 0.015, 1), woodMat);
      backLeg.position.set(0, 0.78, -0.34);
      backLeg.rotation.x = 0.36;
      group.add(backLeg);
      const board = new THREE.Mesh(roundedBox(0.95, 0.78, 0.07, 0.02, 1), woodMat);
      board.position.set(0, 1.18, 0.06);
      board.rotation.x = -0.14;
      group.add(board);
      const canvas = new THREE.Mesh(roundedBox(0.8, 0.64, 0.04, 0.01, 1), accentMat);
      canvas.position.set(0, 1.18, 0.09);
      canvas.rotation.x = -0.14;
      group.add(canvas);
      ['#e8b6b6', '#cfe0c4', '#f2d98c'].forEach((col, i) => {
        const note = new THREE.Mesh(roundedBox(0.19, 0.17, 0.02, 0.005, 1), stdMat(col, 0.85));
        note.position.set(-0.22 + i * 0.22, 1.24 - (i % 2) * 0.16, 0.118);
        note.rotation.x = -0.14;
        group.add(note);
      });
      break;
    }

    case 'lantern': {
      const stand = new THREE.Mesh(
        new THREE.LatheGeometry(
          [
            new THREE.Vector2(0, 0),
            new THREE.Vector2(0.24, 0),
            new THREE.Vector2(0.2, 0.07),
            new THREE.Vector2(0.09, 0.14),
            new THREE.Vector2(0, 0.14),
          ],
          20,
        ),
        brassMat,
      );
      group.add(stand);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, 1.15, 14), brassMat);
      pole.position.set(0, 0.66, 0);
      group.add(pole);
      const glow = new THREE.Mesh(
        roundedBox(0.24, 0.3, 0.24, 0.03, 1),
        stdMat(accent, 0.18, 0, accent, 1.4),
      );
      glow.position.set(0, 1.32, 0);
      group.add(glow);
      // 4 brass cage bars
      for (const cx of [-0.13, 0.13]) {
        for (const cz of [-0.13, 0.13]) {
          const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.32, 8), brassMat);
          bar.position.set(cx, 1.32, cz);
          group.add(bar);
        }
      }
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.2, 8), brassMat);
      cap.position.set(0, 1.57, 0);
      group.add(cap);
      break;
    }

    case 'floor_lamp': {
      // Turned round wooden side table supporting a glowing amber pleated parlor table lamp
      const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.36, 0.065, 28), woodMat);
      tableTop.position.set(0, 0.62, 0);
      group.add(tableTop);
      const tableRim = new THREE.Mesh(new THREE.TorusGeometry(0.368, 0.022, 10, 32), darkWoodMat);
      tableRim.rotation.x = Math.PI / 2;
      tableRim.position.set(0, 0.61, 0);
      group.add(tableRim);
      const tablePed = new THREE.Mesh(
        new THREE.LatheGeometry(
          [
            new THREE.Vector2(0, 0),
            new THREE.Vector2(0.24, 0),
            new THREE.Vector2(0.2, 0.07),
            new THREE.Vector2(0.085, 0.16),
            new THREE.Vector2(0.11, 0.34),
            new THREE.Vector2(0.07, 0.52),
            new THREE.Vector2(0.18, 0.59),
            new THREE.Vector2(0, 0.59),
          ],
          24,
        ),
        darkWoodMat,
      );
      group.add(tablePed);

      // Ornate brass lamp base + stem
      const base = new THREE.Mesh(
        new THREE.LatheGeometry(
          [
            new THREE.Vector2(0, 0),
            new THREE.Vector2(0.16, 0),
            new THREE.Vector2(0.14, 0.05),
            new THREE.Vector2(0.075, 0.13),
            new THREE.Vector2(0.095, 0.22),
            new THREE.Vector2(0.04, 0.32),
            new THREE.Vector2(0.045, 0.44),
            new THREE.Vector2(0, 0.44),
          ],
          24,
        ),
        brassMat,
      );
      base.position.set(0, 0.65, 0);
      group.add(base);

      // Wide flared glowing pleated parchment lampshade
      const shadePts = [
        new THREE.Vector2(0.19, 0.42),
        new THREE.Vector2(0.24, 0.29),
        new THREE.Vector2(0.35, 0.08),
        new THREE.Vector2(0.42, 0),
      ];
      const shade = new THREE.Mesh(
        new THREE.LatheGeometry(shadePts, 30),
        new THREE.MeshStandardMaterial({
          color: accent,
          roughness: 0.75, // F-08: matches bulb stdMat so shade+bulb batch
          metalness: 0.03,
          emissive: new THREE.Color('#ffcb66'),
          emissiveIntensity: 1.45,
          side: THREE.DoubleSide,
        }),
      );
      shade.position.set(0, 1.0, 0);
      group.add(shade);

      const shadeTrim = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.015, 8, 30), brassMat);
      shadeTrim.rotation.x = Math.PI / 2;
      shadeTrim.position.set(0, 1.0, 0);
      group.add(shadeTrim);
      const topFinial = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), brassMat);
      topFinial.position.set(0, 1.46, 0);
      group.add(topFinial);
      // Warm inner bulb glow core
      const bulbMat = stdMat('#fff3c4', 0.1, 0, '#ffcb66', 1.45);
      bulbMat.side = THREE.DoubleSide; // match shade bucket (F-08)
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), bulbMat);
      bulb.position.set(0, 1.15, 0);
      group.add(bulb);
      break;
    }

    case 'mushroom_lamp': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.23, 0.1, 20), stdMat('#728056', 0.9));
      base.position.set(0, 0.05, 0);
      group.add(base);
      const stemCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.08, 0),
        new THREE.Vector3(0.04, 0.3, 0.02),
        new THREE.Vector3(0, 0.56, 0),
      ]);
      const stem = new THREE.Mesh(
        new THREE.TubeGeometry(stemCurve, 16, 0.085, 14, false),
        stdMat('#f4e8d2', 0.72, 0, '#ffe39c', 0.5),
      );
      group.add(stem);
      const cap = new THREE.Mesh(
        createMushroomCapGeometry(0.34),
        // Same glow key as the stem so cap+stem batch (F-08)
        stdMat(primary, 0.55, 0.03, '#ffe39c', 0.5),
      );
      cap.position.set(0, 0.52, 0);
      group.add(cap);
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI * 2) / 8;
        const r = i % 2 === 0 ? 0.17 : 0.25;
        const y = i % 2 === 0 ? 0.72 : 0.64;
        const spot = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), paperMat);
        spot.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
        spot.scale.set(1, 0.45, 1);
        group.add(spot);
      }
      break;
    }

    case 'plant_pot': {
      const potPts = [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.18, 0),
        new THREE.Vector2(0.24, 0.28),
        new THREE.Vector2(0.28, 0.32),
        new THREE.Vector2(0.28, 0.39),
        new THREE.Vector2(0.21, 0.39),
        new THREE.Vector2(0.2, 0.34),
        new THREE.Vector2(0, 0.34),
      ];
      group.add(new THREE.Mesh(new THREE.LatheGeometry(potPts, 16), woodMat));

      const leafMat = stdMat(accent, 0.78);
      if (_sharedLeafGeo) {
        for (let i = 0; i < 9; i++) {
          const a = (i * Math.PI * 2) / 9;
          const lf = new THREE.Mesh(_sharedLeafGeo, leafMat);
          lf.userData.sharedGeo = true;
          lf.position.set(Math.cos(a) * 0.08, 0.36 + (i % 2) * 0.06, Math.sin(a) * 0.08);
          lf.rotation.set(0.55 + (i % 3) * 0.18, -a + Math.PI / 2, 0);
          lf.scale.setScalar(1.0 + (i % 3) * 0.25);
          group.add(lf);
        }
      }
      if (_sharedFlowerGeo) {
        const colors = ['#e8adc0', '#f5de7c', '#c8a8dc'];
        for (let i = 0; i < 4; i++) {
          const a = i * 1.57 + 0.3;
          const fl = new THREE.Mesh(_sharedFlowerGeo, stdMat(colors[i % 3], 0.65));
          fl.userData.sharedGeo = true;
          fl.position.set(Math.cos(a) * 0.16, 0.56 + (i % 2) * 0.08, Math.sin(a) * 0.16);
          fl.rotation.set(0.25, a, 0.2);
          group.add(fl);
        }
      }
      break;
    }

    case 'crystal_orb': {
      const base = new THREE.Mesh(
        new THREE.LatheGeometry(
          [
            new THREE.Vector2(0, 0),
            new THREE.Vector2(0.3, 0),
            new THREE.Vector2(0.25, 0.09),
            new THREE.Vector2(0.08, 0.22),
            new THREE.Vector2(0.05, 0.56),
            new THREE.Vector2(0.14, 0.66),
            new THREE.Vector2(0, 0.66),
          ],
          24,
        ),
        brassMat,
      );
      group.add(base);
      const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.024, 12, 36), brassMat);
      ring1.position.set(0, 0.96, 0);
      ring1.rotation.x = 0.6;
      const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.41, 0.018, 12, 36), brassMat);
      ring2.position.set(0, 0.96, 0);
      ring2.rotation.y = 0.8;
      group.add(ring1, ring2);
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 12, 8),
        new THREE.MeshPhysicalMaterial({
          color: accent,
          roughness: 0.06,
          metalness: 0.05,
          clearcoat: 1,
          iridescence: 0.85,
          transparent: true,
          opacity: 0.88,
          emissive: new THREE.Color(accent),
          emissiveIntensity: 0.4,
        }),
      );
      orb.position.set(0, 0.96, 0);
      group.add(orb);
      break;
    }

    case 'globe': {
      const base = new THREE.Mesh(
        new THREE.LatheGeometry(
          [
            new THREE.Vector2(0, 0),
            new THREE.Vector2(0.3, 0),
            new THREE.Vector2(0.26, 0.08),
            new THREE.Vector2(0.09, 0.2),
            new THREE.Vector2(0.05, 0.66),
            new THREE.Vector2(0.12, 0.72),
            new THREE.Vector2(0, 0.72),
          ],
          24,
        ),
        woodMat,
      );
      group.add(base);
      const arc = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.026, 12, 36), brassMat);
      arc.position.set(0, 1.04, 0);
      arc.rotation.z = 0.35;
      const arc2 = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.018, 10, 36), brassMat);
      arc2.position.set(0, 1.04, 0);
      arc2.rotation.x = Math.PI / 2;
      group.add(arc, arc2);
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(0.29, 32, 24),
        stdMat(accent, 0.42, 0.14),
      );
      sphere.position.set(0, 1.04, 0);
      group.add(sphere);
      break;
    }
  }

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55, 1.55),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.42,
    }),
  );
  shadow.name = 'item-contact-shadow';
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;
  group.add(shadow);

  addShadowFlag(group, true, true);
  shadow.castShadow = false;
  shadow.receiveShadow = false;

  // Park every pre-built material on the group so the manor teardown can
  // dispose the ones this item's type never used (F-07 — otherwise each
  // unused material leaks on every rebuild).
  group.userData.materials = [woodMat, darkWoodMat, accentMat, brassMat, paperMat];

  group.scale.setScalar(item.scale || 1);
  group.rotation.y = item.rotationY || 0;
  return group;
}

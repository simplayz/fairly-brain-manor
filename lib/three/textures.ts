import * as THREE from 'three';
import { FloorMaterialId } from '../types';

export interface ManorTextureSet {
  plasterBump: THREE.CanvasTexture;
  woodOak: THREE.CanvasTexture;
  woodBirch: THREE.CanvasTexture;
  terracottaTile: THREE.CanvasTexture;
  mossStone: THREE.CanvasTexture;
  slateTile: THREE.CanvasTexture;
  shingleBump: THREE.CanvasTexture;
  mossGround: THREE.CanvasTexture;
  windowGlow: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  rugPattern: THREE.CanvasTexture;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTex(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createManorTextures(maxAnisotropy: number): ManorTextureSet {
  const rand = seededRand(4217);
  const aniso = Math.max(1, Math.min(8, maxAnisotropy));

  // F-12: toroidal stamping — a shape that crosses a canvas edge is
  // redrawn on the opposite side so RepeatWrapping tiles without seams.
  const drawWrapped = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    extent: number,
    draw: (cx: number, cy: number) => void,
  ): void => {
    const xs = [x];
    const ys = [y];
    if (x < extent) xs.push(x + 256);
    else if (x > 256 - extent) xs.push(x - 256);
    if (y < extent) ys.push(y + 256);
    else if (y > 256 - extent) ys.push(y - 256);
    for (const cx of xs) for (const cy of ys) draw(cx, cy);
  };

  // 1. Plaster bump
  const [plasterC, plasterCtx] = makeCanvas(256);
  plasterCtx.fillStyle = '#808080';
  plasterCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3200; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 1 + rand() * 5;
    const v = Math.floor(110 + rand() * 38);
    plasterCtx.fillStyle = `rgba(${v},${v},${v},0.16)`;
    drawWrapped(plasterCtx, x, y, r, (cx, cy) => {
      plasterCtx.beginPath();
      plasterCtx.arc(cx, cy, r, 0, Math.PI * 2);
      plasterCtx.fill();
    });
  }
  const plasterBump = configureTex(plasterC, aniso, false, 2, 2);

  // 2. Wood planks helper
  function buildPlanks(base: string, dark: string, light: string): THREE.CanvasTexture {
    const [c, ctx] = makeCanvas(256);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 256, 256);
    const plankCount = 8;
    const plankH = 256 / plankCount;
    for (let row = 0; row < plankCount; row++) {
      const y = row * plankH;
      const shade = rand() > 0.5 ? light : dark;
      ctx.fillStyle = shade;
      ctx.globalAlpha = 0.14 + rand() * 0.12;
      ctx.fillRect(0, y, 256, plankH - 1);

      ctx.globalAlpha = 0.25;
      for (let g = 0; g < 16; g++) {
        ctx.strokeStyle = rand() > 0.4 ? dark : light;
        ctx.lineWidth = 0.8 + rand() * 1.1;
        ctx.beginPath();
        const gy = y + rand() * plankH;
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(85, gy + (rand() - 0.5) * 3, 170, gy + (rand() - 0.5) * 3, 256, gy);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = dark;
      ctx.fillRect(0, y + plankH - 1.5, 256, 1.5);
      // Staggered vertical seam
      const seamX = ((row * 97 + 41) % 210) + 20;
      ctx.fillRect(seamX, y, 1.5, plankH);
    }
    ctx.globalAlpha = 1;
    return configureTex(c, aniso, true, 2, 2);
  }

  const woodOak = buildPlanks('#ba8d63', '#7a5232', '#d7b084');
  const woodBirch = buildPlanks('#d4ba96', '#9e7f5a', '#e8d7bc');

  // 3. Terracotta tiles
  const [terraC, terraCtx] = makeCanvas(256);
  terraCtx.fillStyle = '#c2b09c';
  terraCtx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const tint = rand() > 0.5 ? '#c88b72' : '#be7f67';
      terraCtx.fillStyle = tint;
      terraCtx.fillRect(col * 64 + 3, row * 64 + 3, 58, 58);
      terraCtx.fillStyle = 'rgba(255,235,215,0.12)';
      terraCtx.fillRect(col * 64 + 6, row * 64 + 6, 52, 16);
    }
  }
  const terracottaTile = configureTex(terraC, aniso, true, 2, 2);

  // 4. Moss stone
  const [stoneC, stoneCtx] = makeCanvas(256);
  stoneCtx.fillStyle = '#757d69';
  stoneCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 42; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const rw = 26 + rand() * 34;
    const rh = 20 + rand() * 26;
    const v = 135 + Math.floor(rand() * 45);
    const extent = Math.max(rw, rh) / 2 + 4;
    drawWrapped(stoneCtx, x, y, extent, (cx, cy) => {
      stoneCtx.fillStyle = `rgb(${v},${v - 2},${v - 8})`;
      stoneCtx.beginPath();
      stoneCtx.roundRect(cx - rw / 2, cy - rh / 2, rw, rh, 10);
      stoneCtx.fill();
      stoneCtx.strokeStyle = 'rgba(72,82,62,0.45)';
      stoneCtx.lineWidth = 2;
      stoneCtx.stroke();
    });
  }
  const mossStone = configureTex(stoneC, aniso, true, 1.5, 1.5);

  // 5. Slate tile
  const [slateC, slateCtx] = makeCanvas(256);
  slateCtx.fillStyle = '#5f6b75';
  slateCtx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 6; c++) {
      const shade = 104 + Math.floor(rand() * 28);
      slateCtx.fillStyle = `rgb(${shade - 6},${shade + 2},${shade + 10})`;
      slateCtx.fillRect(c * 42.6 + 2, r * 42.6 + 2, 39, 39);
    }
  }
  const slateTile = configureTex(slateC, aniso, true, 2, 2);

  // 6. Scalloped shingle bump
  const [shC, shCtx] = makeCanvas(256);
  shCtx.fillStyle = '#606060';
  shCtx.fillRect(0, 0, 256, 256);
  const sRows = 8;
  const sCols = 8;
  const cellW = 256 / sCols;
  const cellH = 256 / sRows;
  for (let r = 0; r <= sRows; r++) {
    const offset = (r % 2) * (cellW / 2);
    for (let c = -1; c <= sCols; c++) {
      const cx = c * cellW + offset + cellW / 2;
      const cy = r * cellH;
      const grad = shCtx.createLinearGradient(cx, cy - cellH * 0.5, cx, cy + cellH * 0.7);
      grad.addColorStop(0, '#505050');
      grad.addColorStop(0.7, '#d8d8d8');
      grad.addColorStop(1, '#323232');
      shCtx.fillStyle = grad;
      shCtx.beginPath();
      shCtx.arc(cx, cy, cellW * 0.52, 0, Math.PI, false);
      shCtx.lineTo(cx - cellW * 0.52, cy - cellH * 0.55);
      shCtx.lineTo(cx + cellW * 0.52, cy - cellH * 0.55);
      shCtx.closePath();
      shCtx.fill();
    }
  }
  const shingleBump = configureTex(shC, aniso, false, 3, 2);

  // 7. Mossy grass ground
  const [mossC, mossCtx] = makeCanvas(256);
  mossCtx.fillStyle = '#8b995e';
  mossCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2400; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 2 + rand() * 8;
    const palette = ['#7b8a4e', '#98a665', '#6e7e46', '#a4b072', '#829055'];
    const color = palette[Math.floor(rand() * palette.length)];
    drawWrapped(mossCtx, x, y, r, (cx, cy) => {
      mossCtx.fillStyle = color;
      mossCtx.globalAlpha = 0.35;
      mossCtx.beginPath();
      mossCtx.arc(cx, cy, r, 0, Math.PI * 2);
      mossCtx.fill();
    });
  }
  mossCtx.globalAlpha = 1;
  const mossGround = configureTex(mossC, aniso, true, 3, 3);

  // 8. Warm glowing paned window texture
  const [winC, winCtx] = makeCanvas(256);
  const wGrad = winCtx.createRadialGradient(128, 128, 18, 128, 128, 165);
  wGrad.addColorStop(0, '#fff7cf');
  wGrad.addColorStop(0.55, '#ffd074');
  wGrad.addColorStop(1, '#d88c42');
  winCtx.fillStyle = wGrad;
  winCtx.fillRect(0, 0, 256, 256);
  winCtx.strokeStyle = '#6f4e36';
  winCtx.lineWidth = 14;
  winCtx.strokeRect(7, 7, 242, 242);
  winCtx.lineWidth = 10;
  winCtx.beginPath();
  winCtx.moveTo(128, 0);
  winCtx.lineTo(128, 256);
  winCtx.moveTo(0, 96);
  winCtx.lineTo(256, 96);
  winCtx.moveTo(0, 178);
  winCtx.lineTo(256, 178);
  winCtx.stroke();
  const windowGlow = configureTex(winC, aniso, true, 1, 1);

  // 9. Soft radial contact shadow
  const [shdC, shdCtx] = makeCanvas(256);
  const sGrad = shdCtx.createRadialGradient(128, 128, 12, 128, 128, 126);
  sGrad.addColorStop(0, 'rgba(54,42,30,0.46)');
  sGrad.addColorStop(0.55, 'rgba(54,42,30,0.18)');
  sGrad.addColorStop(1, 'rgba(54,42,30,0.0)');
  shdCtx.fillStyle = sGrad;
  shdCtx.fillRect(0, 0, 256, 256);
  const contactShadow = new THREE.CanvasTexture(shdC);
  contactShadow.colorSpace = THREE.SRGBColorSpace;
  contactShadow.needsUpdate = true;

  // 10. Woven rug pattern
  const [rugC, rugCtx] = makeCanvas(256);
  rugCtx.fillStyle = '#e5dccd';
  rugCtx.fillRect(0, 0, 256, 256);
  rugCtx.strokeStyle = 'rgba(255,255,255,0.45)';
  rugCtx.lineWidth = 10;
  rugCtx.strokeRect(18, 18, 220, 220);
  rugCtx.strokeStyle = 'rgba(60,42,28,0.28)';
  rugCtx.lineWidth = 4;
  rugCtx.strokeRect(32, 32, 192, 192);
  // Subtle diamond motif
  rugCtx.beginPath();
  rugCtx.moveTo(128, 56);
  rugCtx.lineTo(192, 128);
  rugCtx.lineTo(128, 200);
  rugCtx.lineTo(64, 128);
  rugCtx.closePath();
  rugCtx.fillStyle = 'rgba(255,248,235,0.28)';
  rugCtx.fill();
  rugCtx.stroke();
  const rugPattern = configureTex(rugC, aniso, true, 1, 1);

  return {
    plasterBump,
    woodOak,
    woodBirch,
    terracottaTile,
    mossStone,
    slateTile,
    shingleBump,
    mossGround,
    windowGlow,
    contactShadow,
    rugPattern,
    dispose: () => {
      plasterBump.dispose();
      woodOak.dispose();
      woodBirch.dispose();
      terracottaTile.dispose();
      mossStone.dispose();
      slateTile.dispose();
      shingleBump.dispose();
      mossGround.dispose();
      windowGlow.dispose();
      contactShadow.dispose();
      rugPattern.dispose();
    },
  };
}

export function getFloorTexture(
  textures: ManorTextureSet,
  id: FloorMaterialId,
): THREE.CanvasTexture {
  switch (id) {
    case 'birch':
      return textures.woodBirch;
    case 'terracotta':
      return textures.terracottaTile;
    case 'moss_stone':
      return textures.mossStone;
    case 'slate':
      return textures.slateTile;
    case 'oak':
    default:
      return textures.woodOak;
  }
}

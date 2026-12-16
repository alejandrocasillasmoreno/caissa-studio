import * as THREE from 'three';

function hash2D(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

export interface ProceduralSurfaceSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export function createWoodOrStoneSurface(
  colorA: string,
  colorB: string,
  isStone: boolean,
  seed: number,
  maxAnisotropy: number
): ProceduralSurfaceSet {
  const size = 256;

  // Color / Albedo Canvas
  const mapCanvas = document.createElement('canvas');
  mapCanvas.width = size;
  mapCanvas.height = size;
  const ctx = mapCanvas.getContext('2d')!;

  // Roughness Canvas
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  ctx.fillStyle = colorA;
  ctx.fillRect(0, 0, size, size);

  rCtx.fillStyle = isStone ? '#6e6e6e' : '#858585';
  rCtx.fillRect(0, 0, size, size);

  const grad = ctx.createLinearGradient(0, 0, size, size * 0.75);
  grad.addColorStop(0, colorA);
  grad.addColorStop(0.55, colorB);
  grad.addColorStop(1, colorA);
  ctx.globalAlpha = 0.65;
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  ctx.globalAlpha = 1;

  if (!isStone) {
    // Organic wood timber fibers and gentle cathedral grain curves
    for (let i = 0; i < 64; i += 1) {
      const yBase = (i / 64) * size;
      const alpha = 0.06 + hash2D(i, 1, seed) * 0.14;
      ctx.strokeStyle = i % 3 === 0 ? colorA : colorB;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 1 + hash2D(i, 2, seed) * 2.4;
      ctx.beginPath();
      const waveAmp = 5 + hash2D(i, 3, seed) * 10;
      const waveFreq = 0.015 + hash2D(i, 4, seed) * 0.018;
      for (let x = 0; x <= size; x += 16) {
        const y = yBase + Math.sin(x * waveFreq + seed + i * 0.25) * waveAmp;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Mirror pore sheen variation onto roughness map
      rCtx.strokeStyle = i % 2 === 0 ? '#5b5b5b' : '#a2a2a2';
      rCtx.globalAlpha = 0.22;
      rCtx.lineWidth = 1.2;
      rCtx.beginPath();
      for (let x = 0; x <= size; x += 24) {
        const y = yBase + Math.sin(x * waveFreq + seed + i * 0.25) * waveAmp;
        if (x === 0) rCtx.moveTo(x, y);
        else rCtx.lineTo(x, y);
      }
      rCtx.stroke();
    }
  } else {
    // Honed marble / slate mineral veins and speckled texture
    for (let i = 0; i < 18; i += 1) {
      ctx.strokeStyle = i % 2 === 0 ? colorB : '#ffffff';
      ctx.globalAlpha = i % 2 === 0 ? 0.2 : 0.08;
      ctx.lineWidth = 0.9 + hash2D(i, 6, seed) * 1.8;
      ctx.beginPath();
      let px = hash2D(i, 7, seed) * size;
      let py = hash2D(i, 8, seed) * size;
      ctx.moveTo(px, py);
      for (let step = 0; step < 6; step += 1) {
        px += (hash2D(i * 6 + step, 9, seed) - 0.35) * 62;
        py += (hash2D(i * 6 + step, 10, seed) - 0.35) * 62;
        ctx.lineTo(px, py);
      }
      ctx.stroke();

      rCtx.strokeStyle = '#999999';
      rCtx.globalAlpha = 0.25;
      rCtx.lineWidth = 1.4;
      rCtx.stroke();
    }
  }

  ctx.globalAlpha = 1;
  rCtx.globalAlpha = 1;

  const map = new THREE.CanvasTexture(mapCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = Math.min(8, maxAnisotropy);
  map.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = Math.min(8, maxAnisotropy);
  roughnessMap.needsUpdate = true;

  return { map, roughnessMap };
}

export function createCoordinateRailTexture(
  labels: string[],
  bgColor: string,
  textColor: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const width = 1024;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = textColor;
  ctx.font = '600 44px "Georgia", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const cellWidth = width / labels.length;
  labels.forEach((label, idx) => {
    const cx = cellWidth * (idx + 0.5);
    ctx.fillText(label.toUpperCase(), cx, height * 0.52);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

export function createRadialContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0, 'rgba(6, 9, 8, 0.58)');
  grad.addColorStop(0.55, 'rgba(6, 9, 8, 0.28)');
  grad.addColorStop(1, 'rgba(6, 9, 8, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

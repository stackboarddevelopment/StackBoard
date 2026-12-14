import type { WsPaletteColor } from '../services/canvas-ws.service.js';

const STAMP_MIN_DIMENSION = 4;
const STAMP_MAX_DIMENSION = 256;
const STAMP_BASE_COINS = 25;
const STAMP_TRANSPARENT_BYTE = 255;

interface QuantizedStampResult {
  indices: Uint8Array;
  previewCanvas: HTMLCanvasElement;
  visiblePixels: number;
}

interface PaletteRgbEntry {
  b: number;
  colorIndex: number;
  g: number;
  r: number;
}

function calculateStampCoinCost(visiblePixels: number): number {
  if (!Number.isFinite(visiblePixels) || visiblePixels <= 0) {
    return 0;
  }
  return STAMP_BASE_COINS + Math.ceil(visiblePixels * 0.18 + Math.pow(visiblePixels, 1.15) * 0.04);
}

function encodeUint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
        reject(new Error('Invalid image dimensions.'));
        return;
      }
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to decode image file.'));
    };
    img.src = objectUrl;
  });
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean.padEnd(6, '0').slice(0, 6);
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) {
    return [255, 255, 255];
  }
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function findNearestPaletteEntry(
  r: number,
  g: number,
  b: number,
  entries: PaletteRgbEntry[]
): PaletteRgbEntry {
  let best = entries[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < entries.length; i++) {
    const p = entries[i];
    const dr = r - p.r;
    const dg = g - p.g;
    const db = b - p.b;
    const dist = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
    if (dist < bestDist) {
      bestDist = dist;
      best = p;
      if (dist === 0) break;
    }
  }
  return best;
}

function clampChannel(val: number): number {
  if (val < 0) return 0;
  if (val > 255) return 255;
  return val;
}

function quantizeImageToPalette(
  img: HTMLImageElement,
  width: number,
  height: number,
  palette: WsPaletteColor[],
  dither: boolean
): QuantizedStampResult {
  const w = Math.max(STAMP_MIN_DIMENSION, Math.min(STAMP_MAX_DIMENSION, Math.round(width)));
  const h = Math.max(STAMP_MIN_DIMENSION, Math.min(STAMP_MAX_DIMENSION, Math.round(height)));

  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = w;
  sampleCanvas.height = h;
  const sCtx = sampleCanvas.getContext('2d');
  if (!sCtx) {
    return {
      indices: new Uint8Array(w * h).fill(STAMP_TRANSPARENT_BYTE),
      previewCanvas: sampleCanvas,
      visiblePixels: 0,
    };
  }
  sCtx.imageSmoothingEnabled = true;
  sCtx.imageSmoothingQuality = 'high';
  sCtx.clearRect(0, 0, w, h);
  sCtx.drawImage(img, 0, 0, w, h);

  const srcData = sCtx.getImageData(0, 0, w, h);
  const rgba = srcData.data;

  const entries: PaletteRgbEntry[] = palette
    .filter((p) => p.isEnabled)
    .map((p) => {
      const [r, g, b] = hexToRgb(p.hexColor);
      return { b, colorIndex: p.colorIndex, g, r };
    });

  const indices = new Uint8Array(w * h).fill(STAMP_TRANSPARENT_BYTE);
  const previewCanvas = document.createElement('canvas');
  previewCanvas.width = w;
  previewCanvas.height = h;
  const pCtx = previewCanvas.getContext('2d');
  if (!pCtx || entries.length === 0) {
    return { indices, previewCanvas, visiblePixels: 0 };
  }

  const outImg = pCtx.createImageData(w, h);
  const out = outImg.data;
  const total = w * h;
  const rBuf = new Float32Array(total);
  const gBuf = new Float32Array(total);
  const bBuf = new Float32Array(total);
  const opaque = new Uint8Array(total);

  for (let i = 0; i < total; i++) {
    const off = i * 4;
    if (rgba[off + 3] >= 128) {
      opaque[i] = 1;
      rBuf[i] = rgba[off];
      gBuf[i] = rgba[off + 1];
      bBuf[i] = rgba[off + 2];
    }
  }

  let visiblePixels = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const off = idx * 4;
      if (!opaque[idx]) {
        indices[idx] = STAMP_TRANSPARENT_BYTE;
        out[off] = 0;
        out[off + 1] = 0;
        out[off + 2] = 0;
        out[off + 3] = 0;
        continue;
      }

      const cr = clampChannel(rBuf[idx]);
      const cg = clampChannel(gBuf[idx]);
      const cb = clampChannel(bBuf[idx]);
      const match = findNearestPaletteEntry(cr, cg, cb, entries);

      indices[idx] = match.colorIndex;
      visiblePixels += 1;
      out[off] = match.r;
      out[off + 1] = match.g;
      out[off + 2] = match.b;
      out[off + 3] = 255;

      if (dither) {
        const er = cr - match.r;
        const eg = cg - match.g;
        const eb = cb - match.b;
        const distribute = (nx: number, ny: number, factor: number): void => {
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) return;
          const nIdx = ny * w + nx;
          if (!opaque[nIdx]) return;
          rBuf[nIdx] += er * factor;
          gBuf[nIdx] += eg * factor;
          bBuf[nIdx] += eb * factor;
        };
        distribute(x + 1, y, 7 / 16);
        distribute(x - 1, y + 1, 3 / 16);
        distribute(x, y + 1, 5 / 16);
        distribute(x + 1, y + 1, 1 / 16);
      }
    }
  }

  pCtx.putImageData(outImg, 0, 0);
  return {
    indices,
    previewCanvas,
    visiblePixels,
  };
}

export {
  STAMP_MAX_DIMENSION,
  STAMP_MIN_DIMENSION,
  STAMP_TRANSPARENT_BYTE,
  calculateStampCoinCost,
  encodeUint8ToBase64,
  loadImageFromFile,
  quantizeImageToPalette,
};

export type { QuantizedStampResult };

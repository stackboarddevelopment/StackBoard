import { deflate, deflateSync } from 'node:zlib';
import { promisify } from 'node:util';

const deflateAsync = promisify(deflate);
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function computeCrc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createPngChunk(type: string, data: Buffer): Buffer {
  const typeBuffer = Buffer.from(type, 'ascii');
  const lengthBuffer = Buffer.alloc(4);
  lengthBuffer.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuffer, data]);
  const crcBuffer = Buffer.alloc(4);
  crcBuffer.writeUInt32BE(computeCrc32(crcInput), 0);

  return Buffer.concat([lengthBuffer, crcInput, crcBuffer]);
}

function hexCharToNibble(code: number): number {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 65 && code <= 70) return code - 55;
  if (code >= 97 && code <= 102) return code - 87;
  return -1;
}

function parseHexColorToRgb(hex: string): [number, number, number] {
  const len = hex.length;
  let start = 0;
  let end = len;
  while (start < end && hex.charCodeAt(start) <= 32) start += 1;
  while (end > start && hex.charCodeAt(end - 1) <= 32) end -= 1;
  if (start < end && hex.charCodeAt(start) === 35) start += 1;

  const span = end - start;
  if (span === 6) {
    const r1 = hexCharToNibble(hex.charCodeAt(start));
    const r2 = hexCharToNibble(hex.charCodeAt(start + 1));
    const g1 = hexCharToNibble(hex.charCodeAt(start + 2));
    const g2 = hexCharToNibble(hex.charCodeAt(start + 3));
    const b1 = hexCharToNibble(hex.charCodeAt(start + 4));
    const b2 = hexCharToNibble(hex.charCodeAt(start + 5));
    if (r1 >= 0 && r2 >= 0 && g1 >= 0 && g2 >= 0 && b1 >= 0 && b2 >= 0) {
      return [(r1 << 4) | r2, (g1 << 4) | g2, (b1 << 4) | b2];
    }
  } else if (span === 3) {
    const r = hexCharToNibble(hex.charCodeAt(start));
    const g = hexCharToNibble(hex.charCodeAt(start + 1));
    const b = hexCharToNibble(hex.charCodeAt(start + 2));
    if (r >= 0 && g >= 0 && b >= 0) {
      return [(r << 4) | r, (g << 4) | g, (b << 4) | b];
    }
  }
  return [255, 255, 255];
}

function buildRgbPngRawBuffer(width: number, height: number, rgbPixels: Uint8Array): {
  raw: Buffer;
  safeHeight: number;
  safeWidth: number;
} {
  const safeWidth = Math.max(1, Math.floor(width));
  const safeHeight = Math.max(1, Math.floor(height));
  const stride = safeWidth * 3;
  const raw = Buffer.alloc((stride + 1) * safeHeight);

  for (let y = 0; y < safeHeight; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    const srcStart = y * stride;
    raw.set(rgbPixels.subarray(srcStart, srcStart + stride), rowStart + 1);
  }

  return { raw, safeHeight, safeWidth };
}

function assembleRgbPng(safeWidth: number, safeHeight: number, compressed: Buffer): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(safeWidth, 0);
  ihdr.writeUInt32BE(safeHeight, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    PNG_SIGNATURE,
    createPngChunk('IHDR', ihdr),
    createPngChunk('IDAT', compressed),
    createPngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeRgbPng(width: number, height: number, rgbPixels: Uint8Array): Buffer {
  const { raw, safeHeight, safeWidth } = buildRgbPngRawBuffer(width, height, rgbPixels);
  const compressed = deflateSync(raw, { level: 6 });
  return assembleRgbPng(safeWidth, safeHeight, compressed);
}

async function encodeRgbPngAsync(width: number, height: number, rgbPixels: Uint8Array): Promise<Buffer> {
  const { raw, safeHeight, safeWidth } = buildRgbPngRawBuffer(width, height, rgbPixels);
  const compressed = await deflateAsync(raw, { level: 6 });
  return assembleRgbPng(safeWidth, safeHeight, compressed);
}

export {
  encodeRgbPng,
  encodeRgbPngAsync,
  parseHexColorToRgb
};

import { deflateSync, inflateSync } from 'node:zlib';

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

function parseHexColorToRgb(hex: string): [number, number, number] {
  const normalized = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(normalized)) {
    return [
      Number.parseInt(normalized.slice(0, 2), 16),
      Number.parseInt(normalized.slice(2, 4), 16),
      Number.parseInt(normalized.slice(4, 6), 16),
    ];
  }
  if (/^[0-9a-fA-F]{3}$/.test(normalized)) {
    return [
      Number.parseInt(normalized[0] + normalized[0], 16),
      Number.parseInt(normalized[1] + normalized[1], 16),
      Number.parseInt(normalized[2] + normalized[2], 16),
    ];
  }
  return [255, 255, 255];
}

function encodeRgbPng(width: number, height: number, rgbPixels: Uint8Array): Buffer {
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

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(safeWidth, 0);
  ihdr.writeUInt32BE(safeHeight, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = deflateSync(raw);

  return Buffer.concat([
    PNG_SIGNATURE,
    createPngChunk('IHDR', ihdr),
    createPngChunk('IDAT', compressed),
    createPngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePngToRgb(pngBuffer: Buffer): { height: number; rgb: Uint8Array; width: number } {
  if (pngBuffer.length < 33 || !pngBuffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Invalid PNG signature.');
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let compression = 0;
  let filter = 0;
  let interlace = 0;
  let ihdrSeen = false;
  const idatChunks: Buffer[] = [];

  while (offset + 8 <= pngBuffer.length) {
    const length = pngBuffer.readUInt32BE(offset);
    const type = pngBuffer.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > pngBuffer.length) {
      throw new Error('Truncated PNG chunk.');
    }

    const data = pngBuffer.subarray(dataStart, dataEnd);
    if (type === 'IHDR') {
      if (length !== 13) {
        throw new Error('Invalid PNG IHDR chunk.');
      }
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      compression = data[10];
      filter = data[11];
      interlace = data[12];
      ihdrSeen = true;
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }

    offset = dataEnd + 4;
  }

  if (!ihdrSeen || width < 1 || height < 1 || width > 2000 || height > 2000) {
    throw new Error('Unsupported PNG dimensions.');
  }
  if (bitDepth !== 8 || compression !== 0 || filter !== 0 || interlace !== 0) {
    throw new Error('Only non-interlaced 8-bit PNG images are supported.');
  }

  let channels = 0;
  if (colorType === 0) channels = 1;
  else if (colorType === 2) channels = 3;
  else if (colorType === 4) channels = 2;
  else if (colorType === 6) channels = 4;
  else {
    throw new Error('Unsupported PNG color type. Please convert image to RGB or RGBA PNG.');
  }

  if (idatChunks.length === 0) {
    throw new Error('Missing PNG pixel data.');
  }

  const compressed = Buffer.concat(idatChunks);
  const inflated = inflateSync(compressed);
  const stride = width * channels;
  const expectedSize = (stride + 1) * height;
  if (inflated.length < expectedSize) {
    throw new Error('Corrupted or incomplete PNG pixel data.');
  }

  const rawPixels = new Uint8Array(height * stride);

  for (let y = 0; y < height; y += 1) {
    const srcRow = y * (stride + 1);
    const filterType = inflated[srcRow];
    const dstRow = y * stride;
    const prevRow = (y - 1) * stride;

    for (let i = 0; i < stride; i += 1) {
      const xByte = inflated[srcRow + 1 + i];
      const left = i >= channels ? rawPixels[dstRow + i - channels] : 0;
      const up = y > 0 ? rawPixels[prevRow + i] : 0;
      const upLeft = y > 0 && i >= channels ? rawPixels[prevRow + i - channels] : 0;

      let val = xByte;
      if (filterType === 1) {
        val = (xByte + left) & 0xff;
      } else if (filterType === 2) {
        val = (xByte + up) & 0xff;
      } else if (filterType === 3) {
        val = (xByte + ((left + up) >> 1)) & 0xff;
      } else if (filterType === 4) {
        val = (xByte + paethPredictor(left, up, upLeft)) & 0xff;
      } else if (filterType !== 0) {
        throw new Error('Unsupported PNG scanline filter.');
      }

      rawPixels[dstRow + i] = val;
    }
  }

  const totalPixels = width * height;
  const rgb = new Uint8Array(totalPixels * 3);

  for (let p = 0; p < totalPixels; p += 1) {
    const dst = p * 3;
    const src = p * channels;
    if (colorType === 0) {
      const v = rawPixels[src];
      rgb[dst] = v;
      rgb[dst + 1] = v;
      rgb[dst + 2] = v;
    } else if (colorType === 2) {
      rgb[dst] = rawPixels[src];
      rgb[dst + 1] = rawPixels[src + 1];
      rgb[dst + 2] = rawPixels[src + 2];
    } else if (colorType === 4) {
      const gray = rawPixels[src];
      const alpha = rawPixels[src + 1] / 255;
      const blended = Math.round(gray * alpha + 255 * (1 - alpha));
      rgb[dst] = blended;
      rgb[dst + 1] = blended;
      rgb[dst + 2] = blended;
    } else {
      const alpha = rawPixels[src + 3] / 255;
      const inv = 1 - alpha;
      rgb[dst] = Math.round(rawPixels[src] * alpha + 255 * inv);
      rgb[dst + 1] = Math.round(rawPixels[src + 1] * alpha + 255 * inv);
      rgb[dst + 2] = Math.round(rawPixels[src + 2] * alpha + 255 * inv);
    }
  }

  return { height, rgb, width };
}

export {
  decodePngToRgb,
  encodeRgbPng,
  parseHexColorToRgb
};

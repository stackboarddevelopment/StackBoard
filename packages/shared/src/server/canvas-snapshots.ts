import { PNG } from 'pngjs';
import zlib from 'zlib';

type CanvasSnapshotTriggerType = 'auto_completed' | 'manual';

interface CanvasSnapshotCanvasMeta {
  height: number;
  name: string;
  templateImage: string | null;
  width: number;
}

interface CanvasSnapshotPixelInput {
  authorName: string | null;
  color: string;
  country: string;
  createdAt: string;
  isAnonymous: boolean;
  message: string;
  title: string;
  x: number;
  y: number;
}

interface CanvasSnapshotHeaderLine {
  createdAt: string;
  height: number;
  name: string;
  paintedPixels: number;
  templateImage: string | null;
  totalPixels: number;
  triggerType: CanvasSnapshotTriggerType;
  uuid: string;
  v: 1;
  width: number;
}

type CanvasSnapshotPixelTuple = [number, number, string, string, string, string, 0 | 1, string | null, string];

interface BuiltCanvasSnapshotArtifacts {
  dataGzipBuffer: Buffer;
  dataSizeBytes: number;
  paintedPixels: number;
  previewPngBuffer: Buffer;
  totalPixels: number;
}

const SNAPSHOT_PREVIEW_MAX_DIMENSION = 512;

function parseHexColorToRgb(hex: string): [number, number, number] {
  const clean = String(hex || '').trim();
  const match = /^#([0-9a-f]{6})$/i.exec(clean);
  if (!match) {
    return [239, 68, 68];
  }
  const value = parseInt(match[1], 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function buildCanvasSnapshotArtifacts(params: {
  canvas: CanvasSnapshotCanvasMeta;
  createdAt: string;
  pixels: CanvasSnapshotPixelInput[];
  snapshotUuid: string;
  triggerType: CanvasSnapshotTriggerType;
}): BuiltCanvasSnapshotArtifacts {
  const width = Math.max(1, Math.floor(params.canvas.width));
  const height = Math.max(1, Math.floor(params.canvas.height));
  const scaleFactor = Math.min(1, SNAPSHOT_PREVIEW_MAX_DIMENSION / Math.max(width, height));
  const outW = Math.max(1, Math.round(width * scaleFactor));
  const outH = Math.max(1, Math.round(height * scaleFactor));

  const png = new PNG({ height: outH, width: outW });
  png.data.fill(255);

  const lines: string[] = [];
  const header: CanvasSnapshotHeaderLine = {
    createdAt: params.createdAt,
    height,
    name: params.canvas.name,
    paintedPixels: params.pixels.length,
    templateImage: params.canvas.templateImage,
    totalPixels: width * height,
    triggerType: params.triggerType,
    uuid: params.snapshotUuid,
    v: 1,
    width,
  };
  lines.push(JSON.stringify(header));

  for (let i = 0; i < params.pixels.length; i++) {
    const px = params.pixels[i];
    const [r, g, b] = parseHexColorToRgb(px.color);
    const outX = Math.max(0, Math.min(outW - 1, Math.floor((px.x * outW) / width)));
    const outY = Math.max(0, Math.min(outH - 1, Math.floor((px.y * outH) / height)));
    const idx = (outY * outW + outX) * 4;
    png.data[idx] = r;
    png.data[idx + 1] = g;
    png.data[idx + 2] = b;
    png.data[idx + 3] = 255;

    const tuple: CanvasSnapshotPixelTuple = [
      px.x,
      px.y,
      px.color,
      px.title,
      px.message,
      px.country,
      px.isAnonymous ? 1 : 0,
      px.isAnonymous ? null : px.authorName,
      px.createdAt,
    ];
    lines.push(JSON.stringify(tuple));
  }

  const previewPngBuffer = PNG.sync.write(png, { colorType: 2 });
  const jsonlString = `${lines.join('\n')}\n`;
  const dataGzipBuffer = zlib.gzipSync(Buffer.from(jsonlString, 'utf8'), { level: 6 });

  return {
    dataGzipBuffer,
    dataSizeBytes: dataGzipBuffer.length,
    paintedPixels: params.pixels.length,
    previewPngBuffer,
    totalPixels: width * height,
  };
}

export {
  SNAPSHOT_PREVIEW_MAX_DIMENSION,
  buildCanvasSnapshotArtifacts
};

export type {
  BuiltCanvasSnapshotArtifacts,
  CanvasSnapshotCanvasMeta,
  CanvasSnapshotHeaderLine,
  CanvasSnapshotPixelInput,
  CanvasSnapshotPixelTuple,
  CanvasSnapshotTriggerType
};

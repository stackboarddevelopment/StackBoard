import fs from 'fs';
import path from 'path';
import { PNG } from 'pngjs';

interface CanvasSizePreset {
  height: number;
  key: string;
  label: string;
  width: number;
}

interface CanvasTemplateItem {
  filename: string;
  height: number;
  id: string;
  label: string;
  sizeKey: string;
  width: number;
}

interface CachedTemplatePixels {
  data: Buffer;
  height: number;
  width: number;
}

const MAX_DECODED_CACHE_ENTRIES = 2;
const decodedTemplateCache = new Map<string, CachedTemplatePixels>();

const CANVAS_SIZE_PRESETS: CanvasSizePreset[] = [
  { height: 512, key: '512x512', label: '512 × 512 px', width: 512 },
  { height: 1024, key: '1024x1024', label: '1024 × 1024 px', width: 1024 },
  { height: 1536, key: '1536x1536', label: '1536 × 1536 px', width: 1536 },
  { height: 2000, key: '2000x2000', label: '2000 × 2000 px', width: 2000 },
];

const CANVAS_TEMPLATE_CATALOG: CanvasTemplateItem[] = [
  { filename: 'sakura-valley.png', height: 512, id: '512x512/sakura-valley.png', label: 'Sakura Valley', sizeKey: '512x512', width: 512 },
  { filename: 'coastal-lighthouse.png', height: 512, id: '512x512/coastal-lighthouse.png', label: 'Coastal Lighthouse', sizeKey: '512x512', width: 512 },
  { filename: 'autumn-shrine.png', height: 512, id: '512x512/autumn-shrine.png', label: 'Autumn Shrine', sizeKey: '512x512', width: 512 },
  { filename: 'alpine-meadow.png', height: 512, id: '512x512/alpine-meadow.png', label: 'Alpine Meadow', sizeKey: '512x512', width: 512 },
  { filename: 'starlit-lake.png', height: 512, id: '512x512/starlit-lake.png', label: 'Starlit Lake', sizeKey: '512x512', width: 512 },
  { filename: 'floating-windmill.png', height: 512, id: '512x512/floating-windmill.png', label: 'Floating Windmill', sizeKey: '512x512', width: 512 },
  { filename: 'golden-canyon.png', height: 1024, id: '1024x1024/golden-canyon.png', label: 'Golden Canyon', sizeKey: '1024x1024', width: 1024 },
  { filename: 'emerald-waterfall.png', height: 1024, id: '1024x1024/emerald-waterfall.png', label: 'Emerald Waterfall', sizeKey: '1024x1024', width: 1024 },
  { filename: 'snowy-village.png', height: 1024, id: '1024x1024/snowy-village.png', label: 'Snowy Village', sizeKey: '1024x1024', width: 1024 },
  { filename: 'lavender-hills.png', height: 1024, id: '1024x1024/lavender-hills.png', label: 'Lavender Hills', sizeKey: '1024x1024', width: 1024 },
  { filename: 'sunset-harbor.png', height: 1024, id: '1024x1024/sunset-harbor.png', label: 'Sunset Harbor', sizeKey: '1024x1024', width: 1024 },
  { filename: 'bamboo-mist.png', height: 1024, id: '1024x1024/bamboo-mist.png', label: 'Bamboo Mist', sizeKey: '1024x1024', width: 1024 },
  { filename: 'aurora-fjord.png', height: 1536, id: '1536x1536/aurora-fjord.png', label: 'Aurora Fjord', sizeKey: '1536x1536', width: 1536 },
  { filename: 'sunflower-train.png', height: 1536, id: '1536x1536/sunflower-train.png', label: 'Sunflower Train', sizeKey: '1536x1536', width: 1536 },
  { filename: 'sakura-valley.png', height: 1536, id: '1536x1536/sakura-valley.png', label: 'Sakura Valley', sizeKey: '1536x1536', width: 1536 },
  { filename: 'coastal-lighthouse.png', height: 1536, id: '1536x1536/coastal-lighthouse.png', label: 'Coastal Lighthouse', sizeKey: '1536x1536', width: 1536 },
  { filename: 'starlit-lake.png', height: 1536, id: '1536x1536/starlit-lake.png', label: 'Starlit Lake', sizeKey: '1536x1536', width: 1536 },
  { filename: 'floating-windmill.png', height: 1536, id: '1536x1536/floating-windmill.png', label: 'Floating Windmill', sizeKey: '1536x1536', width: 1536 },
  { filename: 'aurora-fjord.png', height: 2000, id: '2000x2000/aurora-fjord.png', label: 'Aurora Fjord', sizeKey: '2000x2000', width: 2000 },
  { filename: 'sunflower-train.png', height: 2000, id: '2000x2000/sunflower-train.png', label: 'Sunflower Train', sizeKey: '2000x2000', width: 2000 },
  { filename: 'golden-canyon.png', height: 2000, id: '2000x2000/golden-canyon.png', label: 'Golden Canyon', sizeKey: '2000x2000', width: 2000 },
  { filename: 'emerald-waterfall.png', height: 2000, id: '2000x2000/emerald-waterfall.png', label: 'Emerald Waterfall', sizeKey: '2000x2000', width: 2000 },
  { filename: 'snowy-village.png', height: 2000, id: '2000x2000/snowy-village.png', label: 'Snowy Village', sizeKey: '2000x2000', width: 2000 },
  { filename: 'sunset-harbor.png', height: 2000, id: '2000x2000/sunset-harbor.png', label: 'Sunset Harbor', sizeKey: '2000x2000', width: 2000 },
];

function findCanvasSizePreset(width: number, height: number): CanvasSizePreset | null {
  return CANVAS_SIZE_PRESETS.find((preset) => preset.width === width && preset.height === height) || null;
}

function findCanvasTemplate(templateId: string): CanvasTemplateItem | null {
  const normalized = String(templateId || '').trim();
  return CANVAS_TEMPLATE_CATALOG.find((item) => item.id === normalized) || null;
}

function isValidCanvasTemplateForSize(templateId: string, width: number, height: number): boolean {
  const item = findCanvasTemplate(templateId);
  return Boolean(item && item.width === width && item.height === height);
}

function listCanvasTemplatesBySize(sizeKey: string): CanvasTemplateItem[] {
  const normalized = String(sizeKey || '').trim();
  return CANVAS_TEMPLATE_CATALOG.filter((item) => item.sizeKey === normalized);
}

function getCanvasTemplatesRootDir(): string {
  const envDir = (process.env.CANVAS_TEMPLATES_DIR || '').trim();
  const candidates = [
    envDir,
    path.resolve(process.cwd(), 'assets', 'canvas-templates'),
    path.resolve(process.cwd(), '..', '..', 'assets', 'canvas-templates'),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return candidates[0] || path.resolve(process.cwd(), 'assets', 'canvas-templates');
}

function resolveCanvasTemplateFilePath(
  sizeKey: string,
  filename: string,
  variant: 'full' | 'thumb' = 'full'
): string | null {
  const id = `${String(sizeKey || '').trim()}/${String(filename || '').trim()}`;
  const item = findCanvasTemplate(id);
  if (!item) {
    return null;
  }

  const rootDir = getCanvasTemplatesRootDir();
  const filePath = variant === 'thumb'
    ? path.join(rootDir, item.sizeKey, 'thumbs', item.filename)
    : path.join(rootDir, item.sizeKey, item.filename);

  if (!fs.existsSync(filePath)) {
    return null;
  }

  return filePath;
}

function toHexChannel(value: number): string {
  return Math.max(0, Math.min(255, value)).toString(16).padStart(2, '0');
}

async function loadDecodedTemplate(item: CanvasTemplateItem): Promise<CachedTemplatePixels | null> {
  const cached = decodedTemplateCache.get(item.id);
  if (cached) {
    decodedTemplateCache.delete(item.id);
    decodedTemplateCache.set(item.id, cached);
    return cached;
  }

  const filePath = resolveCanvasTemplateFilePath(item.sizeKey, item.filename, 'full');
  if (!filePath) {
    return null;
  }

  const rawBuffer = await fs.promises.readFile(filePath);
  const parsed = PNG.sync.read(rawBuffer);
  const entry: CachedTemplatePixels = {
    data: parsed.data,
    height: parsed.height,
    width: parsed.width,
  };

  if (decodedTemplateCache.size >= MAX_DECODED_CACHE_ENTRIES) {
    const oldestKey = decodedTemplateCache.keys().next().value;
    if (oldestKey) {
      decodedTemplateCache.delete(oldestKey);
    }
  }
  decodedTemplateCache.set(item.id, entry);
  return entry;
}

async function getCanvasTemplatePixelColor(
  templateId: string | null | undefined,
  x: number,
  y: number,
  fallbackColor = '#ef4444'
): Promise<string> {
  if (!templateId) {
    return fallbackColor;
  }

  const item = findCanvasTemplate(templateId);
  if (!item) {
    return fallbackColor;
  }

  try {
    const decoded = await loadDecodedTemplate(item);
    if (!decoded) {
      return fallbackColor;
    }

    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 ||
      y < 0 ||
      x >= decoded.width ||
      y >= decoded.height
    ) {
      return fallbackColor;
    }

    const idx = (y * decoded.width + x) * 4;
    const r = decoded.data[idx];
    const g = decoded.data[idx + 1];
    const b = decoded.data[idx + 2];
    if (r === undefined || g === undefined || b === undefined) {
      return fallbackColor;
    }

    return `#${toHexChannel(r)}${toHexChannel(g)}${toHexChannel(b)}`;
  } catch {
    return fallbackColor;
  }
}

export {
  CANVAS_SIZE_PRESETS,
  CANVAS_TEMPLATE_CATALOG,
  findCanvasSizePreset,
  findCanvasTemplate,
  getCanvasTemplatePixelColor,
  getCanvasTemplatesRootDir,
  isValidCanvasTemplateForSize,
  listCanvasTemplatesBySize,
  resolveCanvasTemplateFilePath
};

export type {
  CanvasSizePreset,
  CanvasTemplateItem
};

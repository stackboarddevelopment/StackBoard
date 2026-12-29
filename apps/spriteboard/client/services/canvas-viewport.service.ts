interface ActiveCanvasConfig {
  colors: string[];
  cooldown_seconds: number;
  height: number;
  name: string;
  pixel_batch_limit: number;
  uuid: string;
  width: number;
}

interface CanvasViewportCallbacks {
  onBatchLimitReached?: (limit: number) => void;
  onSelectionChange?: (count: number) => void;
}

const MAX_ZOOM_SCALE = 48;
const GRID_MIN_SCALE = 6;
const DRAG_THRESHOLD_PX = 5;
const BOARD_BACKGROUND = '#FFFFFF';
const STAGE_BACKGROUND = '#F5F5FA';
const GRID_BORDER_COLOR = '#E2E8F0';
const OUTLINE_STROKE_COLOR = '#000000';

class CanvasViewportController {
  private boardCanvas: HTMLCanvasElement;
  private boardCtx: CanvasRenderingContext2D;
  private callbacks: CanvasViewportCallbacks = {};
  private config: ActiveCanvasConfig;
  private didDrag = false;
  private displayCanvas: HTMLCanvasElement;
  private displayCtx: CanvasRenderingContext2D;
  private downClientX = 0;
  private downClientY = 0;
  private dpr = 1;
  private hoverX = -1;
  private hoverY = -1;
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private minScale = 0.5;
  private offsetX = 0;
  private offsetY = 0;
  private rafId: number | null = null;
  private readOnly = false;
  private resizeObserver: ResizeObserver | null = null;
  private scale = 1;
  private selectedColor: string;
  private selectedPixels = new Set<string>();
  private stageEl: HTMLElement;
  private viewportHeight = 0;
  private viewportWidth = 0;

  constructor(
    stageEl: HTMLElement,
    displayCanvas: HTMLCanvasElement,
    config: ActiveCanvasConfig,
    callbacks?: CanvasViewportCallbacks
  ) {
    this.stageEl = stageEl;
    this.displayCanvas = displayCanvas;
    this.config = config;
    this.selectedColor = config.colors[0] || '#000000';
    if (callbacks) {
      this.callbacks = callbacks;
    }

    const ctx = displayCanvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to acquire 2D context for display canvas.');
    }
    this.displayCtx = ctx;

    this.boardCanvas = document.createElement('canvas');
    this.boardCanvas.width = config.width;
    this.boardCanvas.height = config.height;
    const bCtx = this.boardCanvas.getContext('2d');
    if (!bCtx) {
      throw new Error('Failed to acquire 2D context for board buffer.');
    }
    this.boardCtx = bCtx;
    this.boardCtx.clearRect(0, 0, config.width, config.height);

    this.bindEvents();
    this.handleResize(true);
  }

  private bindEvents(): void {
    this.displayCanvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    this.displayCanvas.addEventListener('pointerleave', this.onPointerLeave);
    this.displayCanvas.addEventListener('wheel', this.onWheel, { passive: false });

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.handleResize(false);
      });
      this.resizeObserver.observe(this.stageEl);
    }
  }

  private handleResize(fitInitial: boolean): void {
    const rect = this.stageEl.getBoundingClientRect();
    const nextWidth = Math.max(1, Math.floor(rect.width));
    const nextHeight = Math.max(1, Math.floor(rect.height));

    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewportWidth = nextWidth;
    this.viewportHeight = nextHeight;

    this.displayCanvas.width = Math.floor(nextWidth * this.dpr);
    this.displayCanvas.height = Math.floor(nextHeight * this.dpr);

    const padding = 48;
    const availW = Math.max(64, nextWidth - padding * 2);
    const availH = Math.max(64, nextHeight - padding * 2);
    const fitScale = Math.min(availW / this.config.width, availH / this.config.height);

    this.minScale = Math.min(fitScale * 0.5, Math.max(0.25, fitScale * 0.6));

    if (fitInitial || this.scale < this.minScale) {
      this.scale = Math.max(this.minScale, Math.min(MAX_ZOOM_SCALE, fitScale));
      this.offsetX = (nextWidth - this.config.width * this.scale) / 2;
      this.offsetY = (nextHeight - this.config.height * this.scale) / 2;
    } else {
      this.clampOffsets();
    }

    this.requestRender();
  }

  private clampOffsets(): void {
    const boardW = this.config.width * this.scale;
    const boardH = this.config.height * this.scale;
    const marginX = Math.min(120, Math.max(48, this.viewportWidth * 0.15));
    const marginY = Math.min(120, Math.max(48, this.viewportHeight * 0.15));

    const minOffsetX = marginX - boardW;
    const maxOffsetX = this.viewportWidth - marginX;
    const minOffsetY = marginY - boardH;
    const maxOffsetY = this.viewportHeight - marginY;

    this.offsetX = Math.max(minOffsetX, Math.min(maxOffsetX, this.offsetX));
    this.offsetY = Math.max(minOffsetY, Math.min(maxOffsetY, this.offsetY));
  }

  private getPixelAtClientPoint(clientX: number, clientY: number): { x: number; y: number } | null {
    const rect = this.displayCanvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const px = Math.floor((sx - this.offsetX) / this.scale);
    const py = Math.floor((sy - this.offsetY) / this.scale);
    if (px >= 0 && px < this.config.width && py >= 0 && py < this.config.height) {
      return { x: px, y: py };
    }
    return null;
  }

  private updateHoverFromClientPoint(clientX: number, clientY: number): void {
    const pixel = this.getPixelAtClientPoint(clientX, clientY);
    const nextX = pixel ? pixel.x : -1;
    const nextY = pixel ? pixel.y : -1;

    if (nextX !== this.hoverX || nextY !== this.hoverY) {
      this.hoverX = nextX;
      this.hoverY = nextY;
      this.requestRender();
    }
  }

  private togglePixelSelection(x: number, y: number): void {
    if (this.readOnly) {
      return;
    }
    const key = `${x},${y}`;
    if (this.selectedPixels.has(key)) {
      this.selectedPixels.delete(key);
    } else {
      if (this.selectedPixels.size >= this.config.pixel_batch_limit) {
        this.callbacks.onBatchLimitReached?.(this.config.pixel_batch_limit);
        return;
      }
      this.selectedPixels.add(key);
    }
    this.callbacks.onSelectionChange?.(this.selectedPixels.size);
    this.requestRender();
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.isDragging = true;
    this.didDrag = false;
    this.downClientX = e.clientX;
    this.downClientY = e.clientY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.displayCanvas.setPointerCapture?.(e.pointerId);
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.isDragging) {
      if (!this.didDrag) {
        const totalDist = Math.hypot(e.clientX - this.downClientX, e.clientY - this.downClientY);
        if (totalDist >= DRAG_THRESHOLD_PX) {
          this.didDrag = true;
        }
      }
      if (this.didDrag) {
        const dx = e.clientX - this.lastPointerX;
        const dy = e.clientY - this.lastPointerY;
        this.offsetX += dx;
        this.offsetY += dy;
        this.clampOffsets();
      }
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.updateHoverFromClientPoint(e.clientX, e.clientY);
      this.requestRender();
      return;
    }

    if (e.target === this.displayCanvas) {
      this.updateHoverFromClientPoint(e.clientX, e.clientY);
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.isDragging) return;
    const wasClick = !this.didDrag;
    this.isDragging = false;
    this.didDrag = false;

    if (wasClick) {
      const pixel = this.getPixelAtClientPoint(e.clientX, e.clientY);
      if (pixel) {
        this.togglePixelSelection(pixel.x, pixel.y);
      }
    }
  };

  private onPointerLeave = (): void => {
    if (this.hoverX !== -1 || this.hoverY !== -1) {
      this.hoverX = -1;
      this.hoverY = -1;
      this.requestRender();
    }
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const rect = this.displayCanvas.getBoundingClientRect();
    const pointerX = e.clientX - rect.left;
    const pointerY = e.clientY - rect.top;

    const zoomFactor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const nextScale = Math.max(this.minScale, Math.min(MAX_ZOOM_SCALE, this.scale * zoomFactor));
    if (nextScale === this.scale) return;

    const worldX = (pointerX - this.offsetX) / this.scale;
    const worldY = (pointerY - this.offsetY) / this.scale;

    this.scale = nextScale;
    this.offsetX = pointerX - worldX * this.scale;
    this.offsetY = pointerY - worldY * this.scale;
    this.clampOffsets();
    this.updateHoverFromClientPoint(e.clientX, e.clientY);
    this.requestRender();
  };

  private drawPerimeterOutline(ctx: CanvasRenderingContext2D, cells: Set<string>): void {
    if (cells.size === 0) return;

    const strokeW = Math.max(1.25, Math.min(2.25, this.scale * 0.14));
    ctx.beginPath();
    ctx.strokeStyle = OUTLINE_STROKE_COLOR;
    ctx.lineWidth = strokeW;
    ctx.lineCap = 'square';

    for (const key of cells) {
      const sep = key.indexOf(',');
      const x = Number(key.slice(0, sep));
      const y = Number(key.slice(sep + 1));

      const left = this.offsetX + x * this.scale;
      const top = this.offsetY + y * this.scale;
      const right = left + this.scale;
      const bottom = top + this.scale;

      if (!cells.has(`${x},${y - 1}`)) {
        ctx.moveTo(left, top);
        ctx.lineTo(right, top);
      }
      if (!cells.has(`${x},${y + 1}`)) {
        ctx.moveTo(left, bottom);
        ctx.lineTo(right, bottom);
      }
      if (!cells.has(`${x - 1},${y}`)) {
        ctx.moveTo(left, top);
        ctx.lineTo(left, bottom);
      }
      if (!cells.has(`${x + 1},${y}`)) {
        ctx.moveTo(right, top);
        ctx.lineTo(right, bottom);
      }
    }

    ctx.stroke();
  }

  private requestRender(): void {
    if (this.rafId !== null) return;
    this.rafId = window.requestAnimationFrame(() => {
      this.rafId = null;
      this.render();
    });
  }

  private render(): void {
    const ctx = this.displayCtx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = STAGE_BACKGROUND;
    ctx.fillRect(0, 0, this.viewportWidth, this.viewportHeight);

    const drawX = Math.round(this.offsetX);
    const drawY = Math.round(this.offsetY);
    const drawW = Math.round(this.config.width * this.scale);
    const drawH = Math.round(this.config.height * this.scale);

    ctx.fillStyle = BOARD_BACKGROUND;
    ctx.fillRect(drawX, drawY, drawW, drawH);

    if (this.scale >= GRID_MIN_SCALE) {
      const startCol = Math.max(1, Math.floor(-this.offsetX / this.scale));
      const endCol = Math.min(this.config.width - 1, Math.ceil((this.viewportWidth - this.offsetX) / this.scale));
      const startRow = Math.max(1, Math.floor(-this.offsetY / this.scale));
      const endRow = Math.min(this.config.height - 1, Math.ceil((this.viewportHeight - this.offsetY) / this.scale));

      ctx.beginPath();
      ctx.strokeStyle = GRID_BORDER_COLOR;
      ctx.lineWidth = 1;

      for (let col = startCol; col <= endCol; col++) {
        const x = Math.round(this.offsetX + col * this.scale) + 0.5;
        ctx.moveTo(x, drawY);
        ctx.lineTo(x, drawY + drawH);
      }
      for (let row = startRow; row <= endRow; row++) {
        const y = Math.round(this.offsetY + row * this.scale) + 0.5;
        ctx.moveTo(drawX, y);
        ctx.lineTo(drawX + drawW, y);
      }
      ctx.stroke();
    }

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.boardCanvas, drawX, drawY, drawW, drawH);

    ctx.strokeStyle = GRID_BORDER_COLOR;
    ctx.lineWidth = 1;
    ctx.strokeRect(drawX - 0.5, drawY - 0.5, drawW + 1, drawH + 1);

    if (this.selectedPixels.size > 0 || (this.hoverX >= 0 && this.hoverY >= 0)) {
      const outlineCells = new Set<string>(this.selectedPixels);
      if (this.hoverX >= 0 && this.hoverY >= 0) {
        outlineCells.add(`${this.hoverX},${this.hoverY}`);
      }
      this.drawPerimeterOutline(ctx, outlineCells);
    }
  }

  public setReadOnly(readOnly: boolean): void {
    this.readOnly = readOnly;
    if (readOnly && this.selectedPixels.size > 0) {
      this.clearSelection();
    }
  }

  public setSelectedColor(hex: string): void {
    this.selectedColor = hex;
  }

  public getSelectedColor(): string {
    return this.selectedColor;
  }

  public getSelectedCount(): number {
    return this.selectedPixels.size;
  }

  public getSelectedPixels(): Array<{ color: string; x: number; y: number }> {
    const result: Array<{ color: string; x: number; y: number }> = [];
    for (const key of this.selectedPixels) {
      const sep = key.indexOf(',');
      const x = Number(key.slice(0, sep));
      const y = Number(key.slice(sep + 1));
      result.push({ color: this.selectedColor, x, y });
    }
    return result;
  }

  public applyPixels(pixels: Array<[number, number, string]>): void {
    if (!Array.isArray(pixels) || pixels.length === 0) return;
    for (const [x, y, color] of pixels) {
      if (x >= 0 && x < this.config.width && y >= 0 && y < this.config.height) {
        this.boardCtx.fillStyle = color;
        this.boardCtx.fillRect(x, y, 1, 1);
      }
    }
    this.requestRender();
  }

  public clearSelection(): void {
    if (this.selectedPixels.size === 0) return;
    this.selectedPixels.clear();
    this.callbacks.onSelectionChange?.(0);
    this.requestRender();
  }

  public placeSelectedPixels(): number {
    const count = this.selectedPixels.size;
    if (count === 0) return 0;

    this.boardCtx.fillStyle = this.selectedColor;
    for (const key of this.selectedPixels) {
      const sep = key.indexOf(',');
      const x = Number(key.slice(0, sep));
      const y = Number(key.slice(sep + 1));
      this.boardCtx.fillRect(x, y, 1, 1);
    }

    this.selectedPixels.clear();
    this.callbacks.onSelectionChange?.(0);
    this.requestRender();
    return count;
  }

  public destroy(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.displayCanvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.displayCanvas.removeEventListener('pointerleave', this.onPointerLeave);
    this.displayCanvas.removeEventListener('wheel', this.onWheel);
  }
}

export {
  CanvasViewportController
};

export type {
  ActiveCanvasConfig,
  CanvasViewportCallbacks
};

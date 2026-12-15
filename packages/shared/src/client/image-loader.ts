type ImageFallbackKind = 'avatar' | 'default';

type ManagedImageState = 'loading' | 'loaded' | 'fallback';

interface ImageLoaderConfig {
  fallbacks?: Partial<Record<ImageFallbackKind, string>>;
  root?: Document | HTMLElement;
}

interface ManagedImageOptions {
  alt?: string;
  className?: string;
  dataRef?: string;
  decoding?: 'async' | 'auto' | 'sync';
  fallback?: ImageFallbackKind;
  fallbackSrc?: string;
  height?: number;
  loading?: 'eager' | 'lazy';
  referrerPolicy?: ReferrerPolicy;
  shape?: 'circle' | 'rounded' | 'square';
  src: string;
  width?: number;
}

const DEFAULT_FALLBACK_IMAGES: Record<ImageFallbackKind, string> = {
  avatar: '/images/fallbacks/avatar-fallback.svg',
  default: '/images/fallbacks/image-fallback.svg',
};

const TRANSPARENT_PLACEHOLDER_PREFIX = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'";

const HOST_SELECTOR = [
  '.component-avatar',
  '.component-button--avatar',
  '.component-brand',
  '.component-modal-split__visual-stage',
  '.modal-split__visual-stage',
  '.component-media',
].join(', ');

const EMERGENCY_FALLBACK_DATA_URI: Record<ImageFallbackKind, string> = {
  avatar: `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none"><rect width="128" height="128" rx="64" fill="#3f3f46"/><circle cx="64" cy="48" r="20" fill="#e4e4e7"/><path d="M28 106c4.5-19.5 18.5-30 36-30s31.5 10.5 36 30" fill="#e4e4e7"/></svg>')}`,
  default: `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200" fill="none"><rect width="320" height="200" rx="12" fill="#e4e4e7"/><rect x="116" y="64" width="88" height="72" rx="10" stroke="#71717a" stroke-width="4"/><circle cx="141" cy="88" r="7" fill="#71717a"/><path d="M124 126l22-22 16 15 12-12 22 19" stroke="#71717a" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>')}`,
};

const attachedImages = new WeakSet<HTMLImageElement>();

let activeFallbacks: Record<ImageFallbackKind, string> = { ...DEFAULT_FALLBACK_IMAGES };
let activeObserver: MutationObserver | null = null;

function isPlaceholderSrc(rawSrc: string | null): boolean {
  if (!rawSrc) return true;
  const trimmed = rawSrc.trim();
  if (trimmed === '') return true;
  return trimmed.startsWith(TRANSPARENT_PLACEHOLDER_PREFIX);
}

function detectFallbackKind(img: HTMLImageElement): ImageFallbackKind {
  const explicitKind = img.getAttribute('data-fallback');
  if (explicitKind === 'avatar' || explicitKind === 'default') {
    return explicitKind;
  }
  const refAttr = (img.getAttribute('data-ref') || '').toLowerCase();
  if (
    img.classList.contains('component-avatar__img') ||
    Boolean(img.closest('.component-avatar, .component-button--avatar')) ||
    refAttr.includes('avatar')
  ) {
    return 'avatar';
  }
  return 'default';
}

function resolveFallbackUrl(
  img: HTMLImageElement,
  fallbacks: Record<ImageFallbackKind, string>
): string {
  const customSrc = img.getAttribute('data-fallback-src');
  if (customSrc && customSrc.trim() !== '') {
    return customSrc.trim();
  }
  const kind = detectFallbackKind(img);
  return fallbacks[kind] || DEFAULT_FALLBACK_IMAGES[kind];
}

function resolveHostElement(img: HTMLImageElement): HTMLElement | null {
  const parent = img.parentElement;
  if (!parent) {
    return null;
  }
  if (parent.hasAttribute('data-img-host') || parent.matches(HOST_SELECTOR)) {
    parent.classList.add('component-image-host');
    if (!parent.hasAttribute('data-img-host')) {
      parent.setAttribute('data-img-host', 'true');
    }
    return parent;
  }
  const wrapper = document.createElement('span');
  wrapper.className = 'component-media component-image-host';
  wrapper.setAttribute('data-img-host', 'auto');
  parent.insertBefore(wrapper, img);
  wrapper.appendChild(img);
  return wrapper;
}

function setImageState(
  img: HTMLImageElement,
  host: HTMLElement | null,
  state: ManagedImageState
): void {
  img.setAttribute('data-img-state', state);
  if (host) {
    host.setAttribute('data-img-state', state);
  }
}

function applyFallback(
  img: HTMLImageElement,
  fallbacks: Record<ImageFallbackKind, string>
): void {
  const host = resolveHostElement(img);
  const kind = detectFallbackKind(img);

  if (img.dataset.imgFallbackApplied !== 'true') {
    const fallbackUrl = resolveFallbackUrl(img, fallbacks);
    img.dataset.imgFallbackApplied = 'true';
    img.dataset.imgLastSrc = fallbackUrl;
    setImageState(img, host, 'loading');
    img.src = fallbackUrl;
    if (img.complete && img.naturalWidth > 0) {
      setImageState(img, host, 'fallback');
    }
    return;
  }

  if (img.dataset.imgEmergencyApplied !== 'true') {
    const emergencyUrl = EMERGENCY_FALLBACK_DATA_URI[kind];
    img.dataset.imgEmergencyApplied = 'true';
    img.dataset.imgLastSrc = emergencyUrl;
    img.src = emergencyUrl;
    setImageState(img, host, 'fallback');
    return;
  }

  setImageState(img, host, 'fallback');
}

function syncImageState(
  img: HTMLImageElement,
  fallbacks: Record<ImageFallbackKind, string>
): void {
  const host = resolveHostElement(img);
  const rawSrc = img.getAttribute('src');
  const trimmedSrc = rawSrc ? rawSrc.trim() : '';
  const fallbackUrl = resolveFallbackUrl(img, fallbacks);
  const kind = detectFallbackKind(img);
  const emergencyUrl = EMERGENCY_FALLBACK_DATA_URI[kind];

  if (trimmedSrc !== (img.dataset.imgLastSrc || '')) {
    img.dataset.imgLastSrc = trimmedSrc;
    if (trimmedSrc !== fallbackUrl && trimmedSrc !== emergencyUrl) {
      delete img.dataset.imgFallbackApplied;
      delete img.dataset.imgEmergencyApplied;
    }
  }

  if (isPlaceholderSrc(rawSrc)) {
    if (rawSrc !== null && trimmedSrc === '') {
      applyFallback(img, fallbacks);
      return;
    }
    setImageState(img, host, 'loading');
    return;
  }

  if (img.complete) {
    if (img.naturalWidth > 0) {
      setImageState(
        img,
        host,
        img.dataset.imgFallbackApplied === 'true' ? 'fallback' : 'loaded'
      );
      return;
    }
    applyFallback(img, fallbacks);
    return;
  }

  setImageState(img, host, 'loading');
}

function attachImageLoader(img: HTMLImageElement, config?: ImageLoaderConfig): void {
  if (img.getAttribute('data-img-managed') === 'false') {
    return;
  }

  const fallbacks: Record<ImageFallbackKind, string> = config?.fallbacks
    ? { ...activeFallbacks, ...config.fallbacks }
    : activeFallbacks;

  img.classList.add('component-image');

  if (!attachedImages.has(img)) {
    attachedImages.add(img);

    img.addEventListener('load', () => {
      const host = resolveHostElement(img);
      if (isPlaceholderSrc(img.getAttribute('src'))) {
        setImageState(img, host, 'loading');
        return;
      }
      setImageState(
        img,
        host,
        img.dataset.imgFallbackApplied === 'true' ? 'fallback' : 'loaded'
      );
    });

    img.addEventListener('error', () => {
      const currentRaw = img.getAttribute('src');
      if (currentRaw && currentRaw.startsWith(TRANSPARENT_PLACEHOLDER_PREFIX)) {
        const host = resolveHostElement(img);
        setImageState(img, host, 'loading');
        return;
      }
      applyFallback(img, activeFallbacks);
    });
  }

  syncImageState(img, fallbacks);
}

function hydrateManagedImages(
  root: Document | HTMLElement = document,
  config?: ImageLoaderConfig
): void {
  if (root instanceof HTMLImageElement) {
    attachImageLoader(root, config);
    return;
  }
  const images = root.querySelectorAll<HTMLImageElement>('img');
  images.forEach((img) => {
    attachImageLoader(img, config);
  });
}

function setManagedImageSrc(
  img: HTMLImageElement | null | undefined,
  src: string,
  fallback?: ImageFallbackKind
): void {
  if (!img) {
    return;
  }
  if (fallback) {
    img.setAttribute('data-fallback', fallback);
  }

  const trimmed = String(src || '').trim();
  const host = resolveHostElement(img);

  if (trimmed === '') {
    delete img.dataset.imgFallbackApplied;
    delete img.dataset.imgEmergencyApplied;
    applyFallback(img, activeFallbacks);
    attachImageLoader(img);
    return;
  }

  if (isPlaceholderSrc(trimmed)) {
    delete img.dataset.imgFallbackApplied;
    delete img.dataset.imgEmergencyApplied;
    setImageState(img, host, 'loading');
    if (img.getAttribute('src') !== trimmed) {
      img.dataset.imgLastSrc = trimmed;
      img.src = trimmed;
    }
    attachImageLoader(img);
    return;
  }

  const currentSrc = img.getAttribute('src') || '';
  if (currentSrc === trimmed && img.complete) {
    if (img.naturalWidth > 0) {
      setImageState(img, host, 'loaded');
      attachImageLoader(img);
      return;
    }
    applyFallback(img, activeFallbacks);
    attachImageLoader(img);
    return;
  }

  delete img.dataset.imgFallbackApplied;
  delete img.dataset.imgEmergencyApplied;
  img.dataset.imgLastSrc = trimmed;
  setImageState(img, host, 'loading');
  img.src = trimmed;
  attachImageLoader(img);
}

function createManagedImage(options: ManagedImageOptions): HTMLSpanElement {
  const shape = options.shape || 'rounded';
  const host = document.createElement('span');
  host.className = `component-media component-media--${shape} component-image-host`;
  host.setAttribute('data-img-host', 'true');
  host.setAttribute('data-img-state', 'loading');

  const img = document.createElement('img');
  img.className = options.className ? `component-image ${options.className}` : 'component-image';
  img.alt = options.alt || '';
  img.decoding = options.decoding || 'async';
  img.loading = options.loading || 'lazy';

  if (options.referrerPolicy) {
    img.referrerPolicy = options.referrerPolicy;
  }
  if (options.dataRef) {
    img.setAttribute('data-ref', options.dataRef);
  }
  if (options.fallback) {
    img.setAttribute('data-fallback', options.fallback);
  }
  if (options.fallbackSrc) {
    img.setAttribute('data-fallback-src', options.fallbackSrc);
  }
  if (typeof options.width === 'number') {
    img.width = options.width;
  }
  if (typeof options.height === 'number') {
    img.height = options.height;
  }

  img.setAttribute('data-img-state', 'loading');
  host.appendChild(img);
  setManagedImageSrc(img, options.src, options.fallback);
  return host;
}

function getFallbackImageUrl(kind: ImageFallbackKind = 'default'): string {
  return activeFallbacks[kind] || DEFAULT_FALLBACK_IMAGES[kind];
}

function initImageLoader(config?: ImageLoaderConfig): () => void {
  if (config?.fallbacks) {
    activeFallbacks = { ...DEFAULT_FALLBACK_IMAGES, ...config.fallbacks };
  }

  const root = config?.root || (typeof document !== 'undefined' ? document : undefined);
  if (root) {
    hydrateManagedImages(root, config);
  }

  if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && !activeObserver) {
    const observeTarget = document.documentElement || document.body;
    if (observeTarget) {
      activeObserver = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          if (mutation.type === 'attributes') {
            if (mutation.target instanceof HTMLImageElement && mutation.attributeName === 'src') {
              attachImageLoader(mutation.target);
            }
            continue;
          }
          if (mutation.type === 'childList') {
            mutation.addedNodes.forEach((node) => {
              if (node instanceof HTMLElement) {
                hydrateManagedImages(node);
              }
            });
          }
        }
      });

      activeObserver.observe(observeTarget, {
        attributeFilter: ['src'],
        attributes: true,
        childList: true,
        subtree: true,
      });
    }
  }

  return () => {
    if (activeObserver) {
      activeObserver.disconnect();
      activeObserver = null;
    }
  };
}

export {
  DEFAULT_FALLBACK_IMAGES,
  attachImageLoader,
  createManagedImage,
  getFallbackImageUrl,
  hydrateManagedImages,
  initImageLoader,
  setManagedImageSrc
};

export type {
  ImageFallbackKind,
  ImageLoaderConfig,
  ManagedImageOptions,
  ManagedImageState
};

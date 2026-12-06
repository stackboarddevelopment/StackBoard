function showElement(el: HTMLElement | null): void {
  if (el) {
    el.classList.remove('is-hidden');
    if (el.style.display === 'none') {
      el.style.display = '';
    }
  }
}

function hideElement(el: HTMLElement | null): void {
  if (el) {
    el.classList.add('is-hidden');
    el.style.display = 'none';
  }
}

function toggleElement(el: HTMLElement | null, show: boolean): void {
  if (show) {
    showElement(el);
  } else {
    hideElement(el);
  }
}

function escapeHtml(str: string): string {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

interface DropdownOptions {
  onClose?: () => void;
  onOpen?: () => void;
  onSelect?: (value: string, item: HTMLElement) => void;
}

interface DropdownController {
  close: () => void;
  destroy: () => void;
  open: () => void;
  toggle: () => void;
  update: () => void;
}

const activeDropdownClosers = new Set<() => void>();
const viewCleanups = new WeakMap<HTMLElement, Array<() => void>>();

function registerViewCleanup(container: HTMLElement, cleanup: () => void): void {
  const list = viewCleanups.get(container) || [];
  list.push(cleanup);
  viewCleanups.set(container, list);
}

function runViewCleanups(root: HTMLElement | null): void {
  if (!root) return;
  const targets: HTMLElement[] = [
    root,
    ...Array.from(root.children).filter((el): el is HTMLElement => el instanceof HTMLElement),
  ];
  for (const target of targets) {
    const cleanups = viewCleanups.get(target);
    if (!cleanups || cleanups.length === 0) continue;
    viewCleanups.delete(target);
    for (const fn of cleanups) {
      try {
        fn();
      } catch {}
    }
  }
}

function setupSheetDragToDismiss(
  dragZone: HTMLElement,
  sheet: HTMLElement,
  backdrop: HTMLElement | null | undefined,
  onClose: () => void
): () => void {
  const existingCleanup = (dragZone as any).__dragCleanup;
  if (typeof existingCleanup === 'function') {
    existingCleanup();
  }

  dragZone.style.touchAction = 'none';

  let startY = 0;
  let isPointerDown = false;
  let isDragging = false;
  let dragDistance = 0;
  let activePointerId: number | null = null;
  let lastDragEndTime = 0;
  let resetTimer: ReturnType<typeof setTimeout> | null = null;

  const clearResetTimer = () => {
    if (resetTimer) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
  };

  const endDragStyles = () => {
    sheet.classList.remove('is-dragging');
    sheet.style.removeProperty('transform');
    sheet.style.removeProperty('transition');
    if (backdrop) {
      backdrop.style.removeProperty('background-color');
      backdrop.style.removeProperty('transition');
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    if (window.getComputedStyle(dragZone).display === 'none') return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const target = e.target as HTMLElement | null;
    const isInteractive = target?.closest('button:not(.component-modal-card__drag-handle):not(.component-menu__drag-handle), input, select, textarea, a');
    if (isInteractive && !dragZone.contains(isInteractive)) return;

    clearResetTimer();
    startY = e.clientY;
    isPointerDown = true;
    isDragging = false;
    dragDistance = 0;
    activePointerId = e.pointerId;
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!isPointerDown || activePointerId !== e.pointerId) return;
    const deltaY = e.clientY - startY;

    if (!isDragging) {
      if (deltaY <= 5) return;
      isDragging = true;
      sheet.classList.add('is-dragging');
      sheet.style.setProperty('transition', 'none', 'important');
      if (backdrop) {
        backdrop.style.setProperty('transition', 'none', 'important');
      }
      try {
        dragZone.setPointerCapture(e.pointerId);
      } catch {}
    }

    const baseAlpha = document.documentElement.getAttribute('data-theme') === 'dark' ? 0.7 : 0.45;
    if (deltaY > 0) {
      dragDistance = deltaY;
      sheet.style.setProperty('transform', `translateY(${dragDistance}px)`, 'important');
      if (backdrop) {
        const bgAlpha = baseAlpha * Math.max(0, 1 - (dragDistance / 350));
        backdrop.style.setProperty('background-color', `rgba(0, 0, 0, ${bgAlpha.toFixed(3)})`, 'important');
      }
    } else {
      dragDistance = 0;
      sheet.style.setProperty('transform', 'translateY(0)', 'important');
      if (backdrop) {
        backdrop.style.setProperty('background-color', `rgba(0, 0, 0, ${baseAlpha})`, 'important');
      }
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!isPointerDown || activePointerId !== e.pointerId) return;
    isPointerDown = false;
    activePointerId = null;

    if (!isDragging) {
      return;
    }

    isDragging = false;
    sheet.classList.remove('is-dragging');
    lastDragEndTime = Date.now();

    try {
      dragZone.releasePointerCapture(e.pointerId);
    } catch {}

    const dismissThreshold = 80;
    if (dragDistance > dismissThreshold) {
      sheet.style.removeProperty('transition');
      sheet.style.removeProperty('transform');
      if (backdrop) {
        backdrop.style.removeProperty('background-color');
        backdrop.style.removeProperty('transition');
      }
      onClose();
      return;
    }

    const baseAlpha = document.documentElement.getAttribute('data-theme') === 'dark' ? 0.7 : 0.45;
    sheet.style.setProperty('transition', 'transform 0.2s cubic-bezier(0.16, 1, 0.3, 1)', 'important');
    sheet.style.setProperty('transform', 'translateY(0)', 'important');
    if (backdrop) {
      backdrop.style.setProperty('transition', 'background-color 0.2s ease', 'important');
      backdrop.style.setProperty('background-color', `rgba(0, 0, 0, ${baseAlpha})`, 'important');
    }
    resetTimer = setTimeout(() => {
      resetTimer = null;
      endDragStyles();
    }, 200);
  };

  const onPointerCancel = (e: PointerEvent) => {
    if (!isPointerDown || activePointerId !== e.pointerId) return;
    isPointerDown = false;
    activePointerId = null;
    if (!isDragging) return;
    isDragging = false;
    try {
      dragZone.releasePointerCapture(e.pointerId);
    } catch {}
    endDragStyles();
  };

  const onClickCapture = (e: MouseEvent) => {
    if (Date.now() - lastDragEndTime < 250) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  dragZone.addEventListener('pointerdown', onPointerDown);
  dragZone.addEventListener('pointermove', onPointerMove);
  dragZone.addEventListener('pointerup', onPointerUp);
  dragZone.addEventListener('pointercancel', onPointerCancel);
  window.addEventListener('click', onClickCapture, true);

  const cleanup = () => {
    clearResetTimer();
    dragZone.removeEventListener('pointerdown', onPointerDown);
    dragZone.removeEventListener('pointermove', onPointerMove);
    dragZone.removeEventListener('pointerup', onPointerUp);
    dragZone.removeEventListener('pointercancel', onPointerCancel);
    window.removeEventListener('click', onClickCapture, true);
    delete (dragZone as any).__dragCleanup;
  };

  (dragZone as any).__dragCleanup = cleanup;
  return cleanup;
}

function setupDropdown(wrapper: HTMLElement | null, options: DropdownOptions = {}): DropdownController {
  if (!wrapper) {
    return { close: () => {}, destroy: () => {}, open: () => {}, toggle: () => {}, update: () => {} };
  }

  const trigger = wrapper.querySelector<HTMLElement>('.component-dropdown__trigger, .dropdown-trigger, [data-ref*="trigger"]') || (wrapper.firstElementChild as HTMLElement | null);
  const backdrop = wrapper.querySelector<HTMLElement>('.component-menu-backdrop, .dropdown-backdrop, [data-ref*="backdrop"]');
  const menu = wrapper.querySelector<HTMLElement>('.component-menu--dropdown, .menu-panel--dropdown, [data-ref*="dropdown-menu"], [data-ref*="menu"]');
  const textEl = trigger?.querySelector<HTMLElement>('.component-dropdown__trigger-text, .dropdown-trigger__text, [data-ref*="selected-text"]');

  let dragZone = menu?.querySelector<HTMLElement>('.component-menu__drag-zone, .modal-card__drag-zone, [data-ref*="drag-zone"]');
  if (menu && !dragZone) {
    dragZone = document.createElement('div');
    dragZone.className = 'component-menu__drag-zone component-modal-card__drag-zone';
    dragZone.setAttribute('data-ref', 'dropdown-drag-zone');
    dragZone.setAttribute('aria-hidden', 'true');
    dragZone.innerHTML = '<div class="component-menu__drag-handle component-modal-card__drag-handle"></div>';
    menu.insertBefore(dragZone, menu.firstChild);
  }

  let isOpen = false;
  let isClosing = false;
  let isPortaled = false;
  let closeTimer: ReturnType<typeof setTimeout> | null = null;

  const portalToBody = () => {
    if (!backdrop || window.innerWidth > 768) return;
    if (backdrop.parentElement !== document.body) {
      document.body.appendChild(backdrop);
      backdrop.classList.add('component-menu-backdrop--portaled');
      isPortaled = true;
      void backdrop.offsetWidth;
    }
  };

  const restoreFromPortal = () => {
    if (!backdrop || !isPortaled) return;
    backdrop.classList.remove('component-menu-backdrop--portaled');
    isPortaled = false;
    if (wrapper.isConnected) {
      wrapper.appendChild(backdrop);
    } else {
      backdrop.remove();
    }
  };

  const clearInlineStyles = () => {
    menu?.style.removeProperty('transform');
    menu?.style.removeProperty('transition');
    menu?.style.removeProperty('opacity');
    backdrop?.style.removeProperty('background-color');
    backdrop?.style.removeProperty('opacity');
    backdrop?.style.removeProperty('transition');
  };

  const finalizeClose = () => {
    isClosing = false;
    isOpen = false;
    closeTimer = null;
    wrapper.classList.remove('is-open');
    trigger?.classList.remove('is-open');
    backdrop?.classList.remove('is-open');
    menu?.classList.remove('is-open');
    clearInlineStyles();
    restoreFromPortal();
    if (document.querySelectorAll('.component-menu-backdrop.is-open, .component-menu-backdrop--drawer.is-open').length === 0) {
      document.body.classList.remove('dropdown-open');
    }
    options.onClose?.();
  };

  const close = (immediate = false) => {
    if (!isOpen && !menu?.classList.contains('is-open') && !wrapper.classList.contains('is-open')) return;
    if (isClosing && !immediate) return;

    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }

    if (immediate) {
      finalizeClose();
      return;
    }

    isClosing = true;
    isOpen = false;

    if (window.innerWidth <= 768) {
      menu?.style.setProperty('transition', 'transform 0.22s cubic-bezier(0.16, 1, 0.3, 1)', 'important');
      menu?.style.setProperty('transform', 'translateY(100%)', 'important');
      if (backdrop) {
        backdrop.style.setProperty('transition', 'background-color 0.2s ease', 'important');
        backdrop.style.setProperty('background-color', 'transparent', 'important');
      }
    } else {
      menu?.style.setProperty('transition', 'opacity 0.18s ease, transform 0.18s ease', 'important');
      menu?.style.setProperty('opacity', '0', 'important');
      menu?.style.setProperty('transform', 'scale(0.96) translateY(-4px)', 'important');
    }

    closeTimer = setTimeout(finalizeClose, 200);
  };

  const closeImmediate = () => close(true);
  activeDropdownClosers.add(closeImmediate);

  const open = () => {
    if (isOpen && !isClosing) return;

    activeDropdownClosers.forEach((otherClose) => {
      if (otherClose !== closeImmediate) {
        otherClose();
      }
    });

    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }

    isClosing = false;
    isOpen = true;
    clearInlineStyles();

    if (window.innerWidth <= 768) {
      portalToBody();
    } else if (isPortaled) {
      restoreFromPortal();
    }

    wrapper.classList.add('is-open');
    trigger?.classList.add('is-open');
    backdrop?.classList.add('is-open');
    menu?.classList.add('is-open');
    document.body.classList.add('dropdown-open');

    const searchInput = menu?.querySelector<HTMLInputElement>('.component-menu__search-input, .menu-panel__search-input, [data-ref*="search"]');
    if (searchInput && window.innerWidth > 768) {
      setTimeout(() => searchInput.focus(), 60);
    }

    options.onOpen?.();
  };

  let dragCleanup: (() => void) | null = null;
  if (dragZone && menu && backdrop) {
    dragCleanup = setupSheetDragToDismiss(dragZone, menu, backdrop, () => close());
  }

  const toggle = () => {
    if (isOpen && !isClosing) {
      close();
    } else {
      open();
    }
  };

  const handleTriggerClick = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    toggle();
  };

  const handleBackdropClick = (e: MouseEvent) => {
    if (e.target === backdrop) {
      close();
    }
  };

  const handleDocumentClick = (e: MouseEvent) => {
    if (!wrapper.isConnected) {
      destroy();
      return;
    }
    if (!isOpen && !isClosing) return;
    const target = e.target as Node | null;
    if (target && !wrapper.contains(target) && !backdrop?.contains(target) && !menu?.contains(target)) {
      close();
    }
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (!wrapper.isConnected) {
      destroy();
      return;
    }
    if (e.key === 'Escape' && (isOpen || isClosing)) {
      close();
    }
  };

  const handleMenuClick = (e: MouseEvent) => {
    const item = (e.target as HTMLElement | null)?.closest<HTMLElement>('.component-menu__item, [data-val], [data-value], [data-lang]');
    if (!item || !menu?.contains(item)) return;

    e.preventDefault();
    if (item.classList.contains('is-active')) {
      close();
      return;
    }
    const value = item.getAttribute('data-value') || item.getAttribute('data-val') || item.getAttribute('data-lang') || '';
    const label = item.querySelector('.component-menu__item-text')?.textContent || item.textContent || '';

    menu.querySelectorAll('.component-menu__item').forEach((mi) => mi.classList.remove('is-active'));
    item.classList.add('is-active');

    if (textEl && label.trim()) {
      textEl.textContent = label.trim();
    }

    options.onSelect?.(value, item);
    close();
  };

  trigger?.addEventListener('click', handleTriggerClick);
  backdrop?.addEventListener('click', handleBackdropClick);
  menu?.addEventListener('click', handleMenuClick);
  document.addEventListener('click', handleDocumentClick);
  document.addEventListener('keydown', handleKeyDown);

  const destroy = () => {
    activeDropdownClosers.delete(closeImmediate);
    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    if (dragCleanup) {
      dragCleanup();
      dragCleanup = null;
    }
    if (isOpen || isClosing) {
      close(true);
    } else {
      restoreFromPortal();
    }
    trigger?.removeEventListener('click', handleTriggerClick);
    backdrop?.removeEventListener('click', handleBackdropClick);
    menu?.removeEventListener('click', handleMenuClick);
    document.removeEventListener('click', handleDocumentClick);
    document.removeEventListener('keydown', handleKeyDown);
  };

  return {
    close: () => close(),
    destroy,
    open,
    toggle,
    update: () => {},
  };
}

type EmptyStateGraphicType =
  | 'apps'
  | 'audit'
  | 'backups'
  | 'billing'
  | 'canvases'
  | 'default'
  | 'designs'
  | 'error'
  | 'not_found'
  | 'publications'
  | 'purchases'
  | 'reports'
  | 'roles'
  | 'search'
  | 'subscriptions'
  | 'users';

interface RenderEmptyStateOptions {
  container: HTMLElement;
  dataRef?: string;
  desc: string;
  graphicType?: EmptyStateGraphicType;
  isTable?: boolean;
  title: string;
}

const EMPTY_STATE_SVGS: Record<EmptyStateGraphicType, string> = {
  apps: `<svg class="component-empty-state-svg" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="12" y="12" width="17" height="17" rx="4"/><rect x="35" y="12" width="17" height="17" rx="4" opacity="0.4"/><rect x="12" y="35" width="17" height="17" rx="4" opacity="0.4"/><rect x="35" y="35" width="17" height="17" rx="4"/></svg>`,
  audit: `<svg class="component-empty-state-svg" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="17" cy="20" r="2.5"/><line x1="25" y1="20" x2="49" y2="20"/><circle cx="17" cy="32" r="2.5" opacity="0.45"/><line x1="25" y1="32" x2="43" y2="32" opacity="0.45"/><circle cx="17" cy="44" r="2.5"/><line x1="25" y1="44" x2="47" y2="44"/><line x1="17" y1="22.5" x2="17" y2="29.5" opacity="0.25"/><line x1="17" y1="34.5" x2="17" y2="41.5" opacity="0.25"/></svg>`,
  backups: `<svg class="component-empty-state-svg" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="32" cy="19" rx="18" ry="6"/><path d="M14 19v13c0 3.3 8.1 6 18 6s18-2.7 18-6V19" opacity="0.65"/><path d="M14 32v13c0 3.3 8.1 6 18 6s18-2.7 18-6V32" opacity="0.35"/></svg>`,
  billing: `<svg class="component-empty-state-svg" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 11h28v42l-4.5-3.5L37 53l-5-3.5L27 53l-4.5-3.5L18 53V11Z"/><line x1="24" y1="23" x2="40" y2="23" opacity="0.5"/><line x1="24" y1="31" x2="35" y2="31" opacity="0.35"/></svg>`,
  canvases: `<svg class="component-empty-state-svg" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="12" y="12" width="17" height="17" rx="4"/><rect x="35" y="12" width="17" height="17" rx="4" opacity="0.45"/><rect x="12" y="35" width="17" height="17" rx="4" opacity="0.45"/><rect x="35" y="35" width="17" height="17" rx="4" stroke-dasharray="3 3" opacity="0.65"/></svg>`,
  default: `<svg class="component-empty-state-svg" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 36l5-18h26l5 18"/><path d="M14 36h10l3 5h10l3-5h10v13a3 3 0 0 1-3 3H17a3 3 0 0 1-3-3V36Z"/><line x1="24" y1="26" x2="40" y2="26" opacity="0.35"/></svg>`,
  designs: `<svg class="component-empty-state-svg" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="12" y="14" width="40" height="36" rx="6"/><circle cx="24" cy="26" r="3" opacity="0.5"/><path d="M14 44l12-11 8 8 6-5 10 8" opacity="0.45"/></svg>`,
  error: `<svg class="component-empty-state-svg" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="32" cy="32" r="20" opacity="0.75"/><line x1="32" y1="22" x2="32" y2="34"/><circle cx="32" cy="41.5" r="1.2" fill="currentColor" stroke="none"/></svg>`,
  not_found: `<svg class="component-empty-state-svg" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 12h16l10 10v30a3 3 0 0 1-3 3H22a3 3 0 0 1-3-3V15a3 3 0 0 1 3-3Z" opacity="0.7"/><path d="M38 12v10h10" opacity="0.45"/><path d="M28 31a4.2 4.2 0 1 1 6.4 3.5c-1.4.9-2.4 1.8-2.4 3.5"/><circle cx="32" cy="44" r="1.2" fill="currentColor" stroke="none"/></svg>`,
  publications: `<svg class="component-empty-state-svg" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="11" y="18" width="32" height="32" rx="5"/><path d="M21 18v-3a4 4 0 0 1 4-4h24a4 4 0 0 1 4 4v24a4 4 0 0 1-4 4h-6" opacity="0.38"/><circle cx="21" cy="28" r="2.6" opacity="0.55"/><path d="M13 44l9-9 7 7 5-4 8 6" opacity="0.55"/></svg>`,
  purchases: `<svg class="component-empty-state-svg" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 11h28v42l-4.5-3.5L37 53l-5-3.5L27 53l-4.5-3.5L18 53V11Z"/><line x1="24" y1="23" x2="40" y2="23" opacity="0.5"/><line x1="24" y1="31" x2="35" y2="31" opacity="0.35"/></svg>`,
  reports: `<svg class="component-empty-state-svg" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="12" x2="18" y2="52"/><path d="M18 14h24l-4.5 7.5L42 29H18" opacity="0.8"/></svg>`,
  roles: `<svg class="component-empty-state-svg" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M32 11l16 6.5v13.5c0 10.5-6.8 18.8-16 22-9.2-3.2-16-11.5-16-22V17.5L32 11Z"/><circle cx="32" cy="30" r="3.5" opacity="0.45"/></svg>`,
  search: `<svg class="component-empty-state-svg" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="28" cy="28" r="14"/><line x1="38.2" y1="38.2" x2="50" y2="50"/><path d="M23 28h10" opacity="0.4"/></svg>`,
  subscriptions: `<svg class="component-empty-state-svg" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 11h28v42l-4.5-3.5L37 53l-5-3.5L27 53l-4.5-3.5L18 53V11Z"/><line x1="24" y1="23" x2="40" y2="23" opacity="0.5"/><line x1="24" y1="31" x2="35" y2="31" opacity="0.35"/></svg>`,
  users: `<svg class="component-empty-state-svg" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="32" cy="22" r="8"/><path d="M16 49a16 14 0 0 1 32 0" opacity="0.75"/></svg>`,
};

function renderEmptyState(options: RenderEmptyStateOptions): HTMLElement {
  removeEmptyState(options.container, options.dataRef);

  const emptyEl = document.createElement('div');
  emptyEl.className = `component-empty-state${options.isTable ? ' component-empty-state--table' : ''}`;
  if (options.dataRef) {
    emptyEl.setAttribute('data-ref', options.dataRef);
  }

  const graphicKey: EmptyStateGraphicType = options.graphicType && EMPTY_STATE_SVGS[options.graphicType]
    ? options.graphicType
    : 'default';

  const graphicEl = document.createElement('div');
  graphicEl.className = 'component-empty-state-graphic';
  graphicEl.innerHTML = EMPTY_STATE_SVGS[graphicKey];

  const titleEl = document.createElement('h2');
  titleEl.className = 'component-empty-state-title';
  titleEl.textContent = options.title;

  emptyEl.appendChild(graphicEl);
  emptyEl.appendChild(titleEl);

  if (options.desc) {
    const descEl = document.createElement('p');
    descEl.className = 'component-empty-state-desc';
    descEl.textContent = options.desc;
    emptyEl.appendChild(descEl);
  }

  options.container.appendChild(emptyEl);
  return emptyEl;
}

function removeEmptyState(container: HTMLElement, dataRef?: string): void {
  const selector = dataRef ? `[data-ref="${dataRef}"]` : '.component-empty-state';
  const existing = container.querySelector(selector);
  if (existing) {
    existing.remove();
  }
}

function setupSliderPill(
  container: HTMLElement | null,
  onSelect?: (index: number, tab: HTMLElement) => void
): () => void {
  if (!container) return () => {};
  const tabs = Array.from(container.querySelectorAll<HTMLElement>('.component-tab'));
  if (tabs.length === 0) return () => {};
  container.setAttribute('data-tabs', String(tabs.length));
  container.style.setProperty('--slider-tab-count', String(tabs.length));

  const clickListeners: Array<{ el: HTMLElement; listener: (e: MouseEvent) => void }> = [];

  tabs.forEach((tab, index) => {
    const listener = (e: MouseEvent) => {
      e.preventDefault();
      if (tab.classList.contains('is-active')) {
        return;
      }
      tabs.forEach((t) => t.classList.remove('is-active'));
      tab.classList.add('is-active');
      container.setAttribute('data-active-index', String(index));
      container.style.setProperty('--slider-active-index', String(index));
      const cycle = tab.getAttribute('data-cycle');
      if (cycle) {
        container.setAttribute('data-cycle', cycle);
      }
      onSelect?.(index, tab);
    };
    tab.addEventListener('click', listener);
    clickListeners.push({ el: tab, listener });
  });

  return () => {
    clickListeners.forEach(({ el, listener }) => el.removeEventListener('click', listener));
  };
}

interface InfiniteScrollOptions {
  hasMore: () => boolean;
  loadingText?: string;
  onLoadMore: () => Promise<void> | void;
  root?: HTMLElement | null;
  rootMargin?: string;
  sentinel: HTMLElement | null;
}

interface InfiniteScrollController {
  destroy: () => void;
  refresh: () => void;
  setLoading: (loading: boolean) => void;
}

function setupInfiniteScroll(options: InfiniteScrollOptions): InfiniteScrollController {
  const { sentinel, root = null, rootMargin = '240px 0px', hasMore, onLoadMore, loadingText = '' } = options;
  let destroyed = false;
  let isLoading = false;
  let observer: IntersectionObserver | null = null;
  let pendingRaf = 0;

  if (sentinel) {
    sentinel.className = 'component-infinite-sentinel is-hidden';
    sentinel.innerHTML = `<span class="component-badge component-badge--sm is-hidden" data-ref="infinite-scroll-label">${escapeHtml(loadingText)}</span>`;
  }

  const labelEl = sentinel?.querySelector<HTMLElement>('[data-ref="infinite-scroll-label"]') || null;

  const updateVisibility = () => {
    if (!sentinel) return;
    if (destroyed || (!hasMore() && !isLoading)) {
      sentinel.classList.add('is-hidden');
      labelEl?.classList.add('is-hidden');
    } else {
      sentinel.classList.remove('is-hidden');
      if (isLoading && loadingText) {
        labelEl?.classList.remove('is-hidden');
      } else {
        labelEl?.classList.add('is-hidden');
      }
    }
  };

  const triggerLoad = async () => {
    if (destroyed || isLoading || !hasMore() || !sentinel) {
      updateVisibility();
      return;
    }
    isLoading = true;
    updateVisibility();
    try {
      await onLoadMore();
    } finally {
      isLoading = false;
      updateVisibility();
      if (!destroyed && hasMore()) {
        pendingRaf = requestAnimationFrame(() => {
          pendingRaf = 0;
          if (!destroyed && observer && sentinel) {
            observer.unobserve(sentinel);
            observer.observe(sentinel);
          }
        });
      }
    }
  };

  if (sentinel && typeof IntersectionObserver === 'function') {
    void root;
    observer = new IntersectionObserver(
      (entries) => {
        if (destroyed || isLoading || !hasMore() || !sentinel.isConnected) return;
        for (const entry of entries) {
          if (entry.isIntersecting && (entry.boundingClientRect.height > 0 || entry.boundingClientRect.width > 0)) {
            void triggerLoad();
            break;
          }
        }
      },
      {
        root: null,
        rootMargin,
        threshold: 0,
      }
    );
    observer.observe(sentinel);
  }

  updateVisibility();

  return {
    destroy() {
      destroyed = true;
      if (pendingRaf) {
        cancelAnimationFrame(pendingRaf);
        pendingRaf = 0;
      }
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (sentinel) {
        sentinel.classList.add('is-hidden');
      }
    },
    refresh() {
      updateVisibility();
      if (!destroyed && observer && sentinel && hasMore() && !isLoading) {
        if (!sentinel.isConnected) {
          requestAnimationFrame(() => {
            if (!destroyed && observer && sentinel && sentinel.isConnected && hasMore() && !isLoading) {
              observer.unobserve(sentinel);
              observer.observe(sentinel);
            }
          });
          return;
        }
        observer.unobserve(sentinel);
        observer.observe(sentinel);
      }
    },
    setLoading(loading: boolean) {
      isLoading = loading;
      updateVisibility();
    },
  };
}

export {
  escapeHtml,
  hideElement,
  registerViewCleanup,
  removeEmptyState,
  renderEmptyState,
  runViewCleanups,
  setupDropdown,
  setupInfiniteScroll,
  setupSheetDragToDismiss,
  setupSliderPill,
  showElement,
  toggleElement,
};

export type {
  DropdownController,
  DropdownOptions,
  EmptyStateGraphicType,
  InfiniteScrollController,
  InfiniteScrollOptions,
  RenderEmptyStateOptions,
};

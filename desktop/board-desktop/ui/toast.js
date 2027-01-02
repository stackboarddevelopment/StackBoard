(function initToastSystem() {
  const TOAST_ICONS = {
    danger: '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M480-280q17 0 28.5-11.5T520-320q0-17-11.5-28.5T480-360q-17 0-28.5 11.5T440-320q0 17 11.5 28.5T480-280Zm-40-160h80v-240h-80v240Zm40 360q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Z"/></svg>',
    error: '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M480-280q17 0 28.5-11.5T520-320q0-17-11.5-28.5T480-360q-17 0-28.5 11.5T440-320q0 17 11.5 28.5T480-280Zm-40-160h80v-240h-80v240Zm40 360q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Z"/></svg>',
    info: '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M440-280h80v-240h-80v240Zm40-320q17 0 28.5-11.5T520-640q0-17-11.5-28.5T480-680q-17 0-28.5 11.5T440-640q0 17 11.5 28.5T480-600Zm0 520q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Z"/></svg>',
    success: '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="m424-296 282-282-56-56-226 226-114-114-56 56 170 170Zm56 216q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Z"/></svg>',
    warning: '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="m40-120 440-760 440 760H40Zm440-120q17 0 28.5-11.5T520-280q0-17-11.5-28.5T480-320q-17 0-28.5 11.5T440-280q0 17 11.5 28.5T480-240Zm-40-120h80v-200h-80v200Z"/></svg>',
  };

  function showToast(message, type = 'success', customDuration = null) {
    if (!message) return () => {};

    let container = document.querySelector('[data-ref="toast-container"]');
    if (!container) {
      container = document.createElement('div');
      container.className = 'component-toast-container';
      container.setAttribute('data-ref', 'toast-container');
      document.body.appendChild(container);
    }

    const toastEl = document.createElement('div');
    toastEl.className = `component-toast component-toast--${type}`;
    toastEl.setAttribute('data-ref', 'toast-item');

    const iconWrap = document.createElement('div');
    iconWrap.className = 'component-toast__icon';
    iconWrap.setAttribute('data-ref', 'toast-icon');
    iconWrap.innerHTML = TOAST_ICONS[type] || TOAST_ICONS.success;

    const textEl = document.createElement('div');
    textEl.className = 'component-toast__text';
    textEl.setAttribute('data-ref', 'toast-text');
    textEl.textContent = message;

    toastEl.appendChild(iconWrap);
    toastEl.appendChild(textEl);
    container.appendChild(toastEl);

    requestAnimationFrame(() => toastEl.classList.add('is-active'));

    const duration = typeof customDuration === 'number' ? customDuration : 4000;
    let isDismissed = false;

    const dismiss = () => {
      if (isDismissed) return;
      isDismissed = true;
      toastEl.classList.remove('is-active');
      setTimeout(() => {
        toastEl.remove();
        if (container && container.childNodes.length === 0 && container.parentNode) {
          container.remove();
        }
      }, 280);
    };

    toastEl.addEventListener('click', dismiss);
    setTimeout(dismiss, duration);

    return dismiss;
  }

  window.showToast = showToast;
  window.toast = {
    danger: (msg, dur) => showToast(msg, 'danger', dur ?? null),
    error: (msg, dur) => showToast(msg, 'error', dur ?? null),
    info: (msg, dur) => showToast(msg, 'info', dur ?? null),
    success: (msg, dur) => showToast(msg, 'success', dur ?? null),
    warning: (msg, dur) => showToast(msg, 'warning', dur ?? null),
  };
})();

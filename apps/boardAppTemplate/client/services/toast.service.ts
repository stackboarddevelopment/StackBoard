import type { ToastType } from '../types/common.types.js';

let extendedAlertsEnabled = false;

function setToastPreferences(prefs: { extended_alerts?: boolean }): void {
  if (typeof prefs?.extended_alerts === 'boolean') {
    extendedAlertsEnabled = prefs.extended_alerts;
  }
}

function showToast(message: string, type: ToastType = 'success', customDuration: number | null = null): () => void {
  if (!message) return () => {};

  let container = document.querySelector('[data-ref="toast-container"]');
  if (!container) {
    container = document.createElement('div');
    container.className = 'component-toast-container';
    container.setAttribute('data-ref', 'toast-container');
    document.body.appendChild(container);
  }

  const toastEl = document.createElement('div');
  toastEl.className = `component-toast-item component-toast-item--${type}`;
  toastEl.setAttribute('data-ref', 'toast-item');

  let iconName = 'check_circle';
  if (type === 'error' || type === 'danger') {
    iconName = 'error';
  } else if (type === 'warning') {
    iconName = 'warning';
  } else if (type === 'info') {
    iconName = 'info';
  }

  toastEl.innerHTML = `
    <div class="component-toast-item__icon" data-ref="toast-icon">
      <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#${iconName}"></use></svg>
    </div>
    <div class="component-toast-item__text" data-ref="toast-text"></div>
  `;

  const textEl = toastEl.querySelector<HTMLElement>('[data-ref="toast-text"]');
  if (textEl) {
    textEl.textContent = message;
  }

  container.appendChild(toastEl);
  requestAnimationFrame(() => toastEl.classList.add('is-active'));

  const duration = customDuration !== null ? customDuration : (extendedAlertsEnabled ? 8000 : 4000);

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

const toast = {
  danger: (msg: string, dur?: number) => showToast(msg, 'danger', dur ?? null),
  error: (msg: string, dur?: number) => showToast(msg, 'error', dur ?? null),
  info: (msg: string, dur?: number) => showToast(msg, 'info', dur ?? null),
  success: (msg: string, dur?: number) => showToast(msg, 'success', dur ?? null),
  warning: (msg: string, dur?: number) => showToast(msg, 'warning', dur ?? null),
};

export {
  setToastPreferences,
  showToast,
  toast
};
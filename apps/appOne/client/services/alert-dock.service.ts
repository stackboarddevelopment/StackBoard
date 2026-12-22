import { AlarmSoundId, playAlarmSound, stopAlarmSound } from '../utils/alarm-sound.util.js';
import { escapeHtml } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';

interface AlertNotificationInput {
  icon: 'alarm' | 'hourglass_empty';
  repeat: boolean;
  sound: AlarmSoundId;
  title: string;
}

interface ActiveAlertNotification extends AlertNotificationInput {
  alertId: string;
  startedAtMs: number;
}

let activeAlerts: ActiveAlertNotification[] = [];
let dockEl: HTMLElement | null = null;
let tickIntervalId: number | null = null;

function formatElapsedBadge(startedAtMs: number, nowMs: number): string {
  const totalSec = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
  if (totalSec < 60) {
    return `${totalSec}s`;
  }
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

function ensureDockElement(): HTMLElement {
  if (dockEl && document.body.contains(dockEl)) {
    return dockEl;
  }
  dockEl = document.createElement('div');
  dockEl.className = 'component-alert-dock';
  dockEl.setAttribute('data-ref', 'alert-dock');
  document.body.appendChild(dockEl);
  return dockEl;
}

function stopTickingIfEmpty(): void {
  if (activeAlerts.length > 0) return;
  stopAlarmSound();
  if (tickIntervalId !== null) {
    window.clearInterval(tickIntervalId);
    tickIntervalId = null;
  }
  if (dockEl) {
    dockEl.remove();
    dockEl = null;
  }
}

function buildAlertRowMarkup(item: ActiveAlertNotification, className: string, nowMs: number): string {
  const elapsed = formatElapsedBadge(item.startedAtMs, nowMs);
  const dismissLabel = escapeHtml(i18n.t('common.close'));
  return `
    <button type="button" class="${className}" data-ref="alert-dock-item" data-alert-id="${escapeHtml(item.alertId)}" data-tooltip="${dismissLabel}" aria-label="${escapeHtml(item.title)}">
      <span class="component-alert-dock__icon" aria-hidden="true">
        <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=4#${item.icon}"></use></svg>
      </span>
      <span class="component-alert-dock__title" data-ref="alert-dock-title">${escapeHtml(item.title)}</span>
      <span class="component-badge component-badge--sm" data-ref="alert-dock-time">${escapeHtml(elapsed)}</span>
    </button>
  `;
}

function renderDock(): void {
  if (activeAlerts.length === 0) {
    stopTickingIfEmpty();
    return;
  }

  const root = ensureDockElement();
  const nowMs = Date.now();
  const [latest, ...others] = activeAlerts;

  const latestMarkup = buildAlertRowMarkup(latest, 'component-alert-dock__primary', nowMs);
  const stackMarkup = others.length > 0
    ? `
      <div class="component-alert-dock__stack" data-ref="alert-dock-stack">
        ${others.map((item) => buildAlertRowMarkup(item, 'component-alert-dock__item', nowMs)).join('')}
      </div>
    `
    : '';

  root.innerHTML = `${latestMarkup}${stackMarkup}`;

  root.querySelectorAll<HTMLButtonElement>('[data-alert-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-alert-id');
      if (targetId) {
        dismissAlertNotification(targetId);
      }
    });
  });
}

function updateElapsedTimes(): void {
  if (!dockEl || activeAlerts.length === 0) return;
  const nowMs = Date.now();
  dockEl.querySelectorAll<HTMLElement>('[data-alert-id]').forEach((el) => {
    const id = el.getAttribute('data-alert-id');
    const item = activeAlerts.find((a) => a.alertId === id);
    const timeEl = el.querySelector<HTMLElement>('[data-ref="alert-dock-time"]');
    if (item && timeEl) {
      timeEl.textContent = formatElapsedBadge(item.startedAtMs, nowMs);
    }
  });
}

function dismissAlertNotification(alertId: string): void {
  activeAlerts = activeAlerts.filter((a) => a.alertId !== alertId);
  if (activeAlerts.length === 0) {
    stopTickingIfEmpty();
    return;
  }
  renderDock();
}

function pushAlertNotification(input: AlertNotificationInput): string {
  const alertId = `alert-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  activeAlerts.unshift({
    ...input,
    alertId,
    startedAtMs: Date.now(),
  });

  playAlarmSound(input.sound, input.repeat);
  renderDock();

  if (tickIntervalId === null) {
    tickIntervalId = window.setInterval(updateElapsedTimes, 1000);
  }

  return alertId;
}

export {
  dismissAlertNotification,
  pushAlertNotification
};

export type {
  AlertNotificationInput
};

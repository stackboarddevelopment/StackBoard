import {
  AlarmSoundId,
  getAllAlarmSounds,
  playSoundOnce,
} from './alarm-sound.util.js';
import {
  deleteCustomSound,
  formatToolLimitBadge,
  getCustomSounds,
  getToolLimits,
  uploadCustomSound,
} from '../services/tool-sync.service.js';
import { escapeHtml } from './dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import type { SelectDropdownInstance, SelectDropdownOption } from './select-dropdown.util.js';

function buildSoundDropdownOptions(): SelectDropdownOption[] {
  return getAllAlarmSounds().map((sound) => ({
    label: sound.label || (sound.labelKey ? i18n.t(sound.labelKey) : sound.id),
    value: sound.id,
  }));
}

function renderCustomSoundListMarkup(prefix: string): string {
  const customSounds = getCustomSounds();
  if (customSounds.length === 0) return '';
  return customSounds
    .map((sound) => {
      const dur = sound.durationSec > 0 ? ` (${Math.round(sound.durationSec)}s)` : '';
      return `
        <span class="component-badge component-badge--sm" data-ref="${prefix}-custom-sound-badge" data-sound-id="${escapeHtml(sound.id)}">
          <span data-ref="${prefix}-custom-sound-play" data-sound-id="${escapeHtml(sound.id)}">${escapeHtml(sound.name)}${dur}</span>
          <button type="button" class="component-badge__remove" data-ref="${prefix}-custom-sound-delete" data-sound-id="${escapeHtml(sound.id)}" aria-label="${escapeHtml(i18n.t('tools_sync.delete_sound'))}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>
          </button>
        </span>
      `;
    })
    .join('');
}

function renderCustomSoundControlsMarkup(prefix: string): string {
  const limits = getToolLimits();
  const customSounds = getCustomSounds();
  const limitLabel = formatToolLimitBadge(customSounds.length, limits.customSounds);
  return `
    <div class="component-form-group" data-ref="${prefix}-custom-sound-group">
      <div class="component-drawer__switch-row" data-ref="${prefix}-custom-sound-header">
        <span class="component-form-label">${i18n.t('tools_sync.custom_sounds_title')}</span>
        <span class="component-badge component-badge--sm" data-ref="${prefix}-custom-sound-limit">${escapeHtml(limitLabel)}</span>
      </div>
      <div class="component-form-inline" data-ref="${prefix}-custom-sound-upload-row">
        <button type="button" class="component-button component-button--h34" data-ref="${prefix}-btn-upload-sound">
          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#add"></use></svg>
          <span data-ref="${prefix}-btn-upload-sound-text">${i18n.t('tools_sync.upload_sound')}</span>
        </button>
        <input type="file" class="is-hidden" data-ref="${prefix}-input-sound-file" accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/webm,.mp3,.wav,.ogg,.m4a,.webm" />
      </div>
      <span class="component-card__meta" data-ref="${prefix}-custom-sound-hint">${i18n.t('tools_sync.sound_hint')}</span>
      <div class="component-badge-group--wrap" data-ref="${prefix}-custom-sound-list">${renderCustomSoundListMarkup(prefix)}</div>
    </div>
  `;
}

function bindCustomSoundControls(
  rootEl: HTMLElement,
  prefix: string,
  soundDropdown: SelectDropdownInstance,
  onSoundChanged?: (nextSoundId: AlarmSoundId) => void
): void {
  const uploadBtn = rootEl.querySelector<HTMLButtonElement>(`[data-ref="${prefix}-btn-upload-sound"]`);
  const uploadBtnText = rootEl.querySelector<HTMLElement>(`[data-ref="${prefix}-btn-upload-sound-text"]`);
  const fileInput = rootEl.querySelector<HTMLInputElement>(`[data-ref="${prefix}-input-sound-file"]`);
  const limitEl = rootEl.querySelector<HTMLElement>(`[data-ref="${prefix}-custom-sound-limit"]`);
  const listEl = rootEl.querySelector<HTMLElement>(`[data-ref="${prefix}-custom-sound-list"]`);

  const refreshListAndOptions = (preferredValue?: string) => {
    const nextOptions = buildSoundDropdownOptions();
    const currentVal = preferredValue || soundDropdown.getValue() || 'classic';
    const exists = nextOptions.some((o) => o.value === currentVal);
    const resolvedVal = exists ? currentVal : 'classic';
    soundDropdown.setOptions(nextOptions, resolvedVal);
    onSoundChanged?.(resolvedVal);

    if (limitEl) {
      const limits = getToolLimits();
      limitEl.textContent = formatToolLimitBadge(getCustomSounds().length, limits.customSounds);
    }

    if (listEl) {
      listEl.innerHTML = renderCustomSoundListMarkup(prefix);
      bindListEvents();
    }
  };

  const bindListEvents = () => {
    if (!listEl) return;
    listEl.querySelectorAll<HTMLElement>(`[data-ref="${prefix}-custom-sound-play"]`).forEach((playEl) => {
      playEl.addEventListener('click', () => {
        const sid = playEl.getAttribute('data-sound-id');
        if (sid) {
          soundDropdown.setValue(sid);
          onSoundChanged?.(sid);
          playSoundOnce(sid);
        }
      });
    });

    listEl.querySelectorAll<HTMLButtonElement>(`[data-ref="${prefix}-custom-sound-delete"]`).forEach((delBtn) => {
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const sid = delBtn.getAttribute('data-sound-id');
        if (!sid) return;
        delBtn.disabled = true;
        const ok = await deleteCustomSound(sid);
        if (ok) {
          const nextVal = soundDropdown.getValue() === sid ? 'classic' : soundDropdown.getValue();
          refreshListAndOptions(nextVal);
        } else {
          delBtn.disabled = false;
        }
      });
    });
  };

  bindListEvents();

  uploadBtn?.addEventListener('click', () => {
    fileInput?.click();
  });

  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    if (uploadBtn) uploadBtn.disabled = true;
    if (uploadBtnText) uploadBtnText.textContent = i18n.t('tools_sync.uploading_sound');
    try {
      const uploaded = await uploadCustomSound(file);
      if (uploaded) {
        refreshListAndOptions(uploaded.id);
        playSoundOnce(uploaded.id);
      }
    } finally {
      fileInput.value = '';
      if (uploadBtn) uploadBtn.disabled = false;
      if (uploadBtnText) uploadBtnText.textContent = i18n.t('tools_sync.upload_sound');
    }
  });
}

export {
  bindCustomSoundControls,
  buildSoundDropdownOptions,
  renderCustomSoundControlsMarkup
};

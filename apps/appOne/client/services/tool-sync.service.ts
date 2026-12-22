import {
  currentUser,
  deleteApi,
  getApi,
  onAuthChange,
  postApi,
  postFormApi,
  putApi,
} from './api.service.js';
import {
  CustomSoundItem,
  measureAudioDuration,
  setCustomSoundsCache,
} from '../utils/alarm-sound.util.js';
import { escapeHtml } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';
import { toast } from './toast.service.js';
import type { UserPayload } from '../types/auth.types.js';

type ToolKey =
  | 'alarm'
  | 'clock'
  | 'coin_flip'
  | 'currency_converter'
  | 'dice_roller'
  | 'name_picker'
  | 'rps'
  | 'stopwatch'
  | 'team_generator'
  | 'timer'
  | 'unit_converter';

type ToolPlanTier = 'free' | 'pro';

interface ToolPlanLimits {
  alarms: number;
  clocks: number;
  customSoundMaxDurationSec: number;
  customSoundMaxSizeBytes: number;
  customSounds: number;
  isExpanded: boolean;
  timers: number;
}

interface CloudToolStateResponse {
  limits?: ToolPlanLimits;
  ok?: boolean;
  plan?: ToolPlanTier;
  sounds?: CustomSoundItem[];
  states?: Record<string, unknown>;
}

const SYNCED_USER_STORAGE_KEY = 'boardstack_app_one_synced_user_id';

const TOOL_STORAGE_KEYS: Record<ToolKey, string> = {
  alarm: 'boardstack_app_one_alarm_state',
  clock: 'boardstack_app_one_clock_state',
  coin_flip: 'boardstack_app_one_coin_flip_state',
  currency_converter: 'boardstack_app_one_currency_converter_state',
  dice_roller: 'boardstack_app_one_dice_roller_state',
  name_picker: 'boardstack_app_one_name_picker_state',
  rps: 'boardstack_app_one_rps_state',
  stopwatch: 'boardstack_app_one_stopwatch_state',
  team_generator: 'boardstack_app_one_team_generator_state',
  timer: 'boardstack_app_one_timer_state',
  unit_converter: 'boardstack_app_one_unit_converter_state',
};

const FREE_DEFAULT_LIMITS: ToolPlanLimits = {
  alarms: 10,
  clocks: 25,
  customSoundMaxDurationSec: 30,
  customSoundMaxSizeBytes: 2 * 1024 * 1024,
  customSounds: 3,
  isExpanded: false,
  timers: 10,
};

const ALL_TOOL_KEYS: ToolKey[] = [
  'alarm',
  'clock',
  'coin_flip',
  'currency_converter',
  'dice_roller',
  'name_picker',
  'rps',
  'stopwatch',
  'team_generator',
  'timer',
  'unit_converter',
];

let currentPlan: ToolPlanTier = 'free';
let currentLimits: ToolPlanLimits = { ...FREE_DEFAULT_LIMITS };
let customSounds: CustomSoundItem[] = [];
let hydratedCallback: (() => void) | null = null;
let isSyncing = false;
let initialized = false;
const debounceTimers = new Map<ToolKey, number>();
const soundListeners = new Set<() => void>();

function notifySoundListeners(): void {
  setCustomSoundsCache(customSounds);
  for (const listener of soundListeners) {
    try {
      listener();
    } catch {}
  }
}

function onCustomSoundsChange(callback: () => void): () => void {
  soundListeners.add(callback);
  return () => {
    soundListeners.delete(callback);
  };
}

function getToolPlanTier(): ToolPlanTier {
  return currentPlan;
}

function getToolLimits(): ToolPlanLimits {
  return currentLimits;
}

function getCustomSounds(): CustomSoundItem[] {
  return customSounds;
}

function formatToolLimitBadge(current: number, max: number): string {
  if (currentLimits.isExpanded) {
    return i18n.t('tools_sync.limit_expanded_counter', { current });
  }
  return i18n.t('tools_sync.limit_counter', { current, max });
}

function readLocalToolStates(): Partial<Record<ToolKey, Record<string, unknown>>> {
  const result: Partial<Record<ToolKey, Record<string, unknown>>> = {};
  for (const key of ALL_TOOL_KEYS) {
    try {
      const raw = localStorage.getItem(TOOL_STORAGE_KEYS[key]);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        result[key] = parsed as Record<string, unknown>;
      }
    } catch {}
  }
  return result;
}

function detectLocalDataSummary(localStates: Partial<Record<ToolKey, Record<string, unknown>>>): {
  alarmsCount: number;
  clocksCount: number;
  hasAnyData: boolean;
  hasOtherData: boolean;
  timersCount: number;
} {
  const alarmsCount = Array.isArray(localStates.alarm?.alarms) ? localStates.alarm.alarms.length : 0;
  const timersCount = Array.isArray(localStates.timer?.timers) ? localStates.timer.timers.length : 0;
  const clocksCount = Array.isArray(localStates.clock?.worldClocks) ? localStates.clock.worldClocks.length : 0;
  const hasOtherData = Boolean(
    localStates.name_picker ||
    localStates.team_generator ||
    localStates.stopwatch ||
    localStates.coin_flip ||
    localStates.currency_converter ||
    localStates.dice_roller ||
    localStates.rps ||
    localStates.unit_converter
  );
  const hasAnyData = alarmsCount > 0 || timersCount > 0 || clocksCount > 0 || hasOtherData;
  return { alarmsCount, clocksCount, hasAnyData, hasOtherData, timersCount };
}

function writeStatesToLocalStorage(states: Record<string, unknown>): void {
  for (const key of ALL_TOOL_KEYS) {
    const storageKey = TOOL_STORAGE_KEYS[key];
    const value = states[key];
    try {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        localStorage.setItem(storageKey, JSON.stringify(value));
      } else {
        localStorage.removeItem(storageKey);
      }
    } catch {}
  }
}

function mergeArrayByKey(
  cloudArr: unknown,
  localArr: unknown,
  keyField: string,
  maxItems: number
): unknown[] {
  const cloudList = Array.isArray(cloudArr) ? cloudArr : [];
  const localList = Array.isArray(localArr) ? localArr : [];
  const seen = new Set<string>();
  const merged: unknown[] = [];

  for (const item of [...cloudList, ...localList]) {
    if (!item || typeof item !== 'object') continue;
    const idVal = String((item as Record<string, unknown>)[keyField] || '');
    if (idVal && seen.has(idVal)) continue;
    if (idVal) seen.add(idVal);
    merged.push(item);
    if (merged.length >= maxItems) break;
  }

  return merged;
}

function mergeLocalAndCloudStates(
  cloudStates: Record<string, unknown>,
  localStates: Partial<Record<ToolKey, Record<string, unknown>>>
): Record<string, unknown> {
  const merged: Record<string, unknown> = {};

  for (const key of ALL_TOOL_KEYS) {
    const cloudVal = cloudStates[key] as Record<string, unknown> | undefined;
    const localVal = localStates[key];
    if (!cloudVal && !localVal) continue;
    if (!cloudVal && localVal) {
      merged[key] = localVal;
      continue;
    }
    if (cloudVal && !localVal) {
      merged[key] = cloudVal;
      continue;
    }
    if (cloudVal && localVal) {
      if (key === 'alarm') {
        merged[key] = {
          ...localVal,
          ...cloudVal,
          alarms: mergeArrayByKey(cloudVal.alarms, localVal.alarms, 'key', currentLimits.alarms),
        };
      } else if (key === 'timer') {
        merged[key] = {
          ...localVal,
          ...cloudVal,
          timers: mergeArrayByKey(cloudVal.timers, localVal.timers, 'key', currentLimits.timers),
        };
      } else if (key === 'clock') {
        merged[key] = {
          ...localVal,
          ...cloudVal,
          worldClocks: mergeArrayByKey(cloudVal.worldClocks, localVal.worldClocks, 'key', currentLimits.clocks),
        };
      } else {
        merged[key] = { ...cloudVal, ...localVal };
      }
    }
  }

  return merged;
}

function openImportConfirmationModal(
  summary: { alarmsCount: number; clocksCount: number; hasOtherData: boolean; timersCount: number },
  onChoice: (choice: 'cloud' | 'merge') => void
): void {
  const existing = document.querySelector<HTMLElement>('[data-ref="tool-sync-import-modal"]');
  if (existing) existing.remove();

  const badges: string[] = [];
  if (summary.alarmsCount > 0) {
    badges.push(i18n.t('tools_sync.summary_alarms', { count: summary.alarmsCount }));
  }
  if (summary.timersCount > 0) {
    badges.push(i18n.t('tools_sync.summary_timers', { count: summary.timersCount }));
  }
  if (summary.clocksCount > 0) {
    badges.push(i18n.t('tools_sync.summary_clocks', { count: summary.clocksCount }));
  }
  if (summary.hasOtherData) {
    badges.push(i18n.t('tools_sync.summary_lists'));
  }

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop is-open';
  backdrop.setAttribute('data-ref', 'tool-sync-import-modal');
  backdrop.innerHTML = `
    <div class="modal-container" data-ref="sync-modal-container">
      <div class="modal-card" data-ref="sync-modal-card">
        <div class="modal-card__header" data-ref="sync-modal-header">
          <h2 class="modal-card__title" data-ref="sync-modal-title">${escapeHtml(i18n.t('tools_sync.import_modal_title'))}</h2>
        </div>
        <p class="component-subtitle" data-ref="sync-modal-desc">${escapeHtml(i18n.t('tools_sync.import_modal_desc'))}</p>
        ${badges.length > 0 ? `
          <div class="component-badge-group--wrap" data-ref="sync-modal-badges">
            ${badges.map((b) => `<span class="component-badge component-badge--sm">${escapeHtml(b)}</span>`).join('')}
          </div>
        ` : ''}
        <div class="component-drawer__actions" data-ref="sync-modal-actions">
          <button type="button" class="component-button component-button--h34" data-ref="btn-sync-use-cloud">${escapeHtml(i18n.t('tools_sync.import_btn_cloud'))}</button>
          <button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-sync-merge">${escapeHtml(i18n.t('tools_sync.import_btn_merge'))}</button>
        </div>
      </div>
    </div>
  `;

  document.body.classList.add('modal-open');
  document.body.appendChild(backdrop);

  const closeAndPick = (choice: 'cloud' | 'merge') => {
    backdrop.remove();
    if (document.querySelectorAll('.modal-backdrop.is-open').length === 0) {
      document.body.classList.remove('modal-open');
    }
    onChoice(choice);
  };

  backdrop.querySelector<HTMLButtonElement>('[data-ref="btn-sync-use-cloud"]')?.addEventListener('click', () => {
    closeAndPick('cloud');
  });
  backdrop.querySelector<HTMLButtonElement>('[data-ref="btn-sync-merge"]')?.addEventListener('click', () => {
    closeAndPick('merge');
  });
}

async function handleUserSynced(user: UserPayload | null): Promise<void> {
  if (!user) {
    currentPlan = 'free';
    currentLimits = { ...FREE_DEFAULT_LIMITS };
    customSounds = [];
    notifySoundListeners();
    try {
      localStorage.removeItem(SYNCED_USER_STORAGE_KEY);
    } catch {}
    return;
  }

  if (isSyncing) return;
  isSyncing = true;

  try {
    const res = await getApi<CloudToolStateResponse>('/api/tools/state');
    if (!res || !res.ok) {
      return;
    }

    currentPlan = res.plan === 'pro' ? 'pro' : 'free';
    currentLimits = res.limits ? { ...res.limits } : { ...FREE_DEFAULT_LIMITS };
    customSounds = Array.isArray(res.sounds) ? res.sounds : [];
    notifySoundListeners();

    const cloudStates = res.states && typeof res.states === 'object' ? res.states : {};
    const prevSyncedUserId = localStorage.getItem(SYNCED_USER_STORAGE_KEY);

    if (prevSyncedUserId === String(user.id)) {
      if (Object.keys(cloudStates).length > 0) {
        writeStatesToLocalStorage(cloudStates);
      }
      return;
    }

    const localStates = readLocalToolStates();
    const localSummary = detectLocalDataSummary(localStates);
    const hasCloudData = Object.keys(cloudStates).length > 0;

    if (!localSummary.hasAnyData) {
      writeStatesToLocalStorage(cloudStates);
      try {
        localStorage.setItem(SYNCED_USER_STORAGE_KEY, String(user.id));
      } catch {}
      if (hasCloudData && hydratedCallback) {
        hydratedCallback();
      }
      return;
    }

    if (!hasCloudData) {
      openImportConfirmationModal(localSummary, async (choice) => {
        if (choice === 'merge') {
          await postApi('/api/tools/state/import', { states: localStates });
          toast.success(i18n.t('tools_sync.import_done'));
        } else {
          writeStatesToLocalStorage({});
          toast.info(i18n.t('tools_sync.cloud_loaded'));
        }
        try {
          localStorage.setItem(SYNCED_USER_STORAGE_KEY, String(user.id));
        } catch {}
        hydratedCallback?.();
      });
      return;
    }

    openImportConfirmationModal(localSummary, async (choice) => {
      if (choice === 'merge') {
        const merged = mergeLocalAndCloudStates(cloudStates, localStates);
        await postApi('/api/tools/state/import', { states: merged });
        writeStatesToLocalStorage(merged);
        toast.success(i18n.t('tools_sync.import_done'));
      } else {
        writeStatesToLocalStorage(cloudStates);
        toast.info(i18n.t('tools_sync.cloud_loaded'));
      }
      try {
        localStorage.setItem(SYNCED_USER_STORAGE_KEY, String(user.id));
      } catch {}
      hydratedCallback?.();
    });
  } catch {
  } finally {
    isSyncing = false;
  }
}

function syncToolStateToCloud(toolKey: ToolKey, payload: unknown): void {
  if (!currentUser) return;
  const existing = debounceTimers.get(toolKey);
  if (existing !== undefined) {
    window.clearTimeout(existing);
  }
  const timer = window.setTimeout(() => {
    debounceTimers.delete(toolKey);
    void putApi(`/api/tools/state/${toolKey}`, { payload }).catch(() => {});
  }, 350);
  debounceTimers.set(toolKey, timer);
}

async function uploadCustomSound(file: File, customName?: string): Promise<CustomSoundItem | null> {
  if (!currentUser) {
    toast.warning(i18n.t('tools_sync.sound_login_required'));
    return null;
  }

  if (customSounds.length >= currentLimits.customSounds) {
    toast.warning(i18n.t('tools_sync.limit_reached_sounds', { max: currentLimits.customSounds }));
    return null;
  }

  if (file.size > currentLimits.customSoundMaxSizeBytes) {
    toast.error(i18n.t('tools_sync.sound_too_large'));
    return null;
  }

  let durationSec = 0;
  try {
    durationSec = await measureAudioDuration(file);
  } catch {
    toast.error(i18n.t('tools_sync.sound_invalid'));
    return null;
  }

  if (durationSec > currentLimits.customSoundMaxDurationSec) {
    toast.error(i18n.t('tools_sync.sound_too_long'));
    return null;
  }

  const formData = new FormData();
  formData.append('audio', file);
  formData.append('durationSec', String(Math.round(durationSec * 100) / 100));
  if (customName && customName.trim()) {
    formData.append('name', customName.trim());
  }

  const res = await postFormApi<{ code?: string; error?: string; ok?: boolean; sound?: CustomSoundItem }>(
    '/api/tools/sounds',
    formData
  );

  if (!res || !res.ok || !res.sound) {
    if (res?.code === 'SOUND_LIMIT_EXCEEDED') {
      toast.warning(i18n.t('tools_sync.limit_reached_sounds', { max: currentLimits.customSounds }));
    } else if (res?.code === 'SOUND_TOO_LARGE') {
      toast.error(i18n.t('tools_sync.sound_too_large'));
    } else if (res?.code === 'SOUND_TOO_LONG') {
      toast.error(i18n.t('tools_sync.sound_too_long'));
    } else {
      toast.error(res?.error || i18n.t('tools_sync.sound_invalid'));
    }
    return null;
  }

  customSounds = [res.sound, ...customSounds];
  notifySoundListeners();
  toast.success(i18n.t('tools_sync.sound_uploaded'));
  return res.sound;
}

async function deleteCustomSound(soundId: string): Promise<boolean> {
  if (!currentUser) return false;
  const numeric = soundId.replace(/^custom:/, '');
  const res = await deleteApi<{ ok?: boolean }>(`/api/tools/sounds/${encodeURIComponent(numeric)}`);
  if (!res || !res.ok) {
    toast.error(i18n.t('common.error'));
    return false;
  }
  customSounds = customSounds.filter((s) => s.id !== soundId && String(s.numericId) !== numeric);
  notifySoundListeners();
  toast.success(i18n.t('tools_sync.sound_deleted'));
  return true;
}

function initToolSync(onHydrated: () => void): void {
  hydratedCallback = onHydrated;
  if (initialized) return;
  initialized = true;

  onAuthChange((user) => {
    void handleUserSynced(user);
  });

  if (currentUser) {
    void handleUserSynced(currentUser);
  }
}

export {
  deleteCustomSound,
  formatToolLimitBadge,
  getCustomSounds,
  getToolLimits,
  getToolPlanTier,
  initToolSync,
  onCustomSoundsChange,
  syncToolStateToCloud,
  uploadCustomSound
};

export type {
  ToolKey,
  ToolPlanLimits,
  ToolPlanTier
};

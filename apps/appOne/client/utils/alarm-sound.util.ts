import { i18n } from '../i18n/i18n.service.js';

type BuiltinAlarmSoundId = 'bell' | 'chime' | 'classic' | 'digital' | 'radar';
type AlarmSoundId = BuiltinAlarmSoundId | `custom:${number}` | string;

interface AlarmSoundOption {
  id: AlarmSoundId;
  isCustom?: boolean;
  label?: string;
  labelKey?: string;
  url?: string;
}

interface CustomSoundItem {
  durationSec: number;
  id: string;
  mimeType: string;
  name: string;
  numericId: number;
  sizeBytes: number;
  url: string;
}

const ALARM_SOUNDS: AlarmSoundOption[] = [
  { id: 'classic', labelKey: 'alarm.sounds.classic' },
  { id: 'digital', labelKey: 'alarm.sounds.digital' },
  { id: 'bell', labelKey: 'alarm.sounds.bell' },
  { id: 'radar', labelKey: 'alarm.sounds.radar' },
  { id: 'chime', labelKey: 'alarm.sounds.chime' },
];

let audioCtx: AudioContext | null = null;
let loopTimer: number | null = null;
let activeAudioEl: HTMLAudioElement | null = null;
let customSoundsCache: CustomSoundItem[] = [];

function setCustomSoundsCache(sounds: CustomSoundItem[]): void {
  customSoundsCache = Array.isArray(sounds) ? [...sounds] : [];
}

function getCustomSoundsCache(): CustomSoundItem[] {
  return customSoundsCache;
}

function getAllAlarmSounds(): AlarmSoundOption[] {
  const customOpts: AlarmSoundOption[] = customSoundsCache.map((s) => ({
    id: s.id,
    isCustom: true,
    label: s.name,
    url: s.url,
  }));
  return [...ALARM_SOUNDS, ...customOpts];
}

function getAlarmSoundLabel(soundId: AlarmSoundId): string {
  const builtin = ALARM_SOUNDS.find((s) => s.id === soundId);
  if (builtin && builtin.labelKey) {
    return i18n.t(builtin.labelKey);
  }
  const custom = customSoundsCache.find((s) => s.id === soundId);
  if (custom) {
    return custom.name;
  }
  return i18n.t('alarm.sounds.classic');
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!audioCtx) {
    audioCtx = new AudioCtx();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }
  return audioCtx;
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType,
  gainPeak: number
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);
  gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffset);
  gain.gain.exponentialRampToValueAtTime(gainPeak, ctx.currentTime + startOffset + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startOffset + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffset);
  osc.stop(ctx.currentTime + startOffset + duration + 0.02);
}

function stopActiveAudioElement(): void {
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.currentTime = 0;
    } catch {}
    activeAudioEl = null;
  }
}

function playCustomAudio(url: string, repeat: boolean): void {
  stopActiveAudioElement();
  try {
    const audio = new Audio(url);
    audio.loop = repeat;
    activeAudioEl = audio;
    audio.addEventListener('ended', () => {
      if (!repeat && activeAudioEl === audio) {
        activeAudioEl = null;
      }
    });
    void audio.play().catch(() => {});
  } catch {}
}

function playSoundOnce(soundId: AlarmSoundId): void {
  if (soundId.startsWith('custom:')) {
    const custom = customSoundsCache.find((s) => s.id === soundId);
    if (custom && custom.url) {
      playCustomAudio(custom.url, false);
      return;
    }
  }

  stopActiveAudioElement();
  const ctx = getAudioContext();
  if (!ctx) return;

  if (soundId === 'digital') {
    scheduleTone(ctx, 1046.5, 0, 0.1, 'triangle', 0.18);
    scheduleTone(ctx, 1318.5, 0.12, 0.1, 'triangle', 0.18);
    scheduleTone(ctx, 1046.5, 0.24, 0.1, 'triangle', 0.18);
    scheduleTone(ctx, 1567.98, 0.36, 0.22, 'triangle', 0.18);
  } else if (soundId === 'bell') {
    scheduleTone(ctx, 784, 0, 0.75, 'sine', 0.22);
    scheduleTone(ctx, 1568, 0, 0.45, 'sine', 0.1);
  } else if (soundId === 'radar') {
    scheduleTone(ctx, 1200, 0, 0.09, 'sine', 0.2);
    scheduleTone(ctx, 1200, 0.18, 0.09, 'sine', 0.2);
    scheduleTone(ctx, 900, 0.4, 0.22, 'sine', 0.18);
  } else if (soundId === 'chime') {
    scheduleTone(ctx, 523.25, 0, 0.35, 'sine', 0.18);
    scheduleTone(ctx, 659.25, 0.15, 0.35, 'sine', 0.18);
    scheduleTone(ctx, 783.99, 0.3, 0.5, 'sine', 0.18);
  } else {
    scheduleTone(ctx, 880, 0, 0.16, 'square', 0.14);
    scheduleTone(ctx, 880, 0.22, 0.16, 'square', 0.14);
    scheduleTone(ctx, 880, 0.44, 0.16, 'square', 0.14);
  }
}

function stopAlarmSound(): void {
  if (loopTimer !== null) {
    window.clearInterval(loopTimer);
    loopTimer = null;
  }
  stopActiveAudioElement();
}

function playAlarmSound(soundId: AlarmSoundId, repeat: boolean): void {
  stopAlarmSound();
  if (soundId.startsWith('custom:')) {
    const custom = customSoundsCache.find((s) => s.id === soundId);
    if (custom && custom.url) {
      playCustomAudio(custom.url, repeat);
      return;
    }
  }
  playSoundOnce(soundId);
  if (repeat) {
    loopTimer = window.setInterval(() => {
      playSoundOnce(soundId);
    }, 1400);
  }
}

function measureAudioDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const audio = new Audio();
    const cleanup = () => {
      URL.revokeObjectURL(objectUrl);
    };
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
      cleanup();
      resolve(duration);
    };
    audio.onerror = () => {
      cleanup();
      reject(new Error('Invalid audio file'));
    };
    audio.src = objectUrl;
  });
}

export {
  ALARM_SOUNDS,
  getAlarmSoundLabel,
  getAllAlarmSounds,
  getCustomSoundsCache,
  measureAudioDuration,
  playAlarmSound,
  playSoundOnce,
  setCustomSoundsCache,
  stopAlarmSound
};

export type {
  AlarmSoundId,
  AlarmSoundOption,
  BuiltinAlarmSoundId,
  CustomSoundItem
};

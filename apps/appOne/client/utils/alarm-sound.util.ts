type AlarmSoundId = 'bell' | 'chime' | 'classic' | 'digital' | 'radar';

interface AlarmSoundOption {
  id: AlarmSoundId;
  labelKey: string;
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

function playSoundOnce(soundId: AlarmSoundId): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  if (soundId === 'classic') {
    scheduleTone(ctx, 880, 0, 0.16, 'square', 0.14);
    scheduleTone(ctx, 880, 0.22, 0.16, 'square', 0.14);
    scheduleTone(ctx, 880, 0.44, 0.16, 'square', 0.14);
  } else if (soundId === 'digital') {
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
  }
}

function stopAlarmSound(): void {
  if (loopTimer !== null) {
    window.clearInterval(loopTimer);
    loopTimer = null;
  }
}

function playAlarmSound(soundId: AlarmSoundId, repeat: boolean): void {
  stopAlarmSound();
  playSoundOnce(soundId);
  if (repeat) {
    loopTimer = window.setInterval(() => {
      playSoundOnce(soundId);
    }, 1400);
  }
}

export {
  ALARM_SOUNDS,
  playAlarmSound,
  playSoundOnce,
  stopAlarmSound
};

export type {
  AlarmSoundId,
  AlarmSoundOption
};

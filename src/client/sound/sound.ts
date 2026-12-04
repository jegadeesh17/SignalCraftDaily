/**
 * Minimal Web Audio API synthesizer for SignalCraft.
 * No external or bundled audio assets are used. An AudioContext is constructed
 * lazily only after the first user gesture (AC-91), and muting silences all
 * active playback immediately (AC-92).
 */

export type SoundCue = 'place' | 'rotate' | 'remove' | 'run' | 'solve';

export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, startTime: number): unknown;
  linearRampToValueAtTime?(value: number, endTime: number): unknown;
  exponentialRampToValueAtTime?(value: number, endTime: number): unknown;
  cancelScheduledValues?(cancelTime: number): unknown;
}

export interface AudioNodeLike {
  connect(destination: unknown): unknown;
  disconnect?(): void;
}

export interface GainNodeLike extends AudioNodeLike {
  gain: AudioParamLike;
}

export interface OscillatorNodeLike extends AudioNodeLike {
  type: OscillatorType;
  frequency: AudioParamLike;
  start(when?: number): void;
  stop(when?: number): void;
  onended: (() => void) | null;
}

export interface AudioContextLike {
  readonly currentTime: number;
  readonly state?: string;
  readonly destination: unknown;
  resume?: () => Promise<unknown>;
  close?: () => Promise<unknown>;
  createOscillator(): OscillatorNodeLike;
  createGain(): GainNodeLike;
}

export interface SoundPlayerOptions {
  initialMuted?: boolean;
  /** Injected AudioContext factory for tests; defaults to browser Web Audio. */
  createContext?: () => AudioContextLike | null;
  /** EventTarget watched for the first user gesture; pass `null` to unlock manually. */
  gestureTarget?: EventTarget | null;
}

export interface SoundPlayer {
  readonly muted: boolean;
  readonly unlocked: boolean;
  unlock(): void;
  play(cue: SoundCue): void;
  setMuted(muted: boolean): void;
  stopAll(): void;
  dispose(): void;
}

interface ToneStep {
  type: OscillatorType;
  startHz: number;
  endHz: number;
  delay: number;
  duration: number;
  peakGain: number;
}

const CUES: Record<SoundCue, readonly ToneStep[]> = {
  place: [{ type: 'triangle', startHz: 260, endHz: 140, delay: 0, duration: 0.055, peakGain: 0.22 }],
  rotate: [{ type: 'triangle', startHz: 420, endHz: 580, delay: 0, duration: 0.045, peakGain: 0.16 }],
  remove: [{ type: 'sine', startHz: 320, endHz: 170, delay: 0, duration: 0.06, peakGain: 0.18 }],
  run: [
    { type: 'triangle', startHz: 220, endHz: 260, delay: 0, duration: 0.065, peakGain: 0.18 },
    { type: 'triangle', startHz: 330, endHz: 370, delay: 0.06, duration: 0.075, peakGain: 0.2 },
  ],
  solve: [
    { type: 'sine', startHz: 523.25, endHz: 523.25, delay: 0, duration: 0.18, peakGain: 0.2 },
    { type: 'sine', startHz: 659.25, endHz: 659.25, delay: 0.075, duration: 0.2, peakGain: 0.2 },
    { type: 'sine', startHz: 783.99, endHz: 783.99, delay: 0.15, duration: 0.28, peakGain: 0.22 },
  ],
};

const GESTURE_EVENTS = ['pointerdown', 'keydown', 'click'] as const;
const GAIN_FLOOR = 0.0001;

function defaultCreateContext(): AudioContextLike | null {
  if (typeof window === 'undefined') return null;
  const host = window as unknown as {
    AudioContext?: new () => AudioContextLike;
    webkitAudioContext?: new () => AudioContextLike;
  };
  const Ctor = host.AudioContext ?? host.webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

export function createSoundPlayer(options: SoundPlayerOptions = {}): SoundPlayer {
  const createContext = options.createContext ?? defaultCreateContext;
  const gestureTarget =
    options.gestureTarget === undefined ? (typeof window !== 'undefined' ? window : null) : options.gestureTarget;

  let muted = Boolean(options.initialMuted);
  let unlocked = false;
  let disposed = false;
  let ctx: AudioContextLike | null = null;
  let master: GainNodeLike | null = null;
  const active = new Set<OscillatorNodeLike>();

  const removeListeners = () => {
    if (!gestureTarget) return;
    for (const eventName of GESTURE_EVENTS) {
      gestureTarget.removeEventListener(eventName, onGesture, true);
    }
  };

  const unlock = () => {
    if (unlocked || disposed) return;
    unlocked = true;
    removeListeners();
  };

  const onGesture = () => {
    unlock();
  };

  if (gestureTarget) {
    for (const eventName of GESTURE_EVENTS) {
      gestureTarget.addEventListener(eventName, onGesture, { capture: true, passive: true });
    }
  }

  const ensureContext = (): AudioContextLike | null => {
    if (ctx) return ctx;
    const created = createContext();
    if (!created) return null;
    ctx = created;
    master = ctx.createGain();
    master.gain.setValueAtTime(muted ? 0 : 1, ctx.currentTime);
    master.gain.value = muted ? 0 : 1;
    master.connect(ctx.destination);
    return ctx;
  };

  const stopAll = () => {
    const now = ctx ? ctx.currentTime : 0;
    if (ctx && master) {
      master.gain.cancelScheduledValues?.(now);
      master.gain.setValueAtTime(0, now);
      master.gain.value = 0;
    }
    for (const osc of [...active]) {
      active.delete(osc);
      try {
        osc.stop(now);
      } catch {
        // Node may already have stopped.
      }
      try {
        osc.disconnect?.();
      } catch {
        // Ignore teardown disconnect errors.
      }
    }
  };

  return {
    get muted() {
      return muted;
    },
    get unlocked() {
      return unlocked;
    },
    unlock,
    play(cue) {
      if (disposed || muted || !unlocked) return;
      const audio = ensureContext();
      if (!audio || !master) return;
      if (audio.state === 'suspended' && audio.resume) {
        Promise.resolve(audio.resume()).catch(() => undefined);
      }
      const now = audio.currentTime;
      for (const step of CUES[cue]) {
        const osc = audio.createOscillator();
        const env = audio.createGain();
        const t0 = now + step.delay;
        const tEnd = t0 + step.duration;

        osc.type = step.type;
        osc.frequency.setValueAtTime(step.startHz, t0);
        if (step.endHz !== step.startHz) {
          osc.frequency.exponentialRampToValueAtTime?.(step.endHz, tEnd);
        }

        env.gain.setValueAtTime(GAIN_FLOOR, t0);
        env.gain.linearRampToValueAtTime?.(step.peakGain, t0 + 0.004);
        env.gain.exponentialRampToValueAtTime?.(GAIN_FLOOR, tEnd);

        osc.connect(env);
        env.connect(master);
        active.add(osc);
        osc.onended = () => {
          active.delete(osc);
          try {
            osc.disconnect?.();
            env.disconnect?.();
          } catch {
            // Ignore teardown disconnect errors.
          }
        };
        osc.start(t0);
        osc.stop(tEnd + 0.005);
      }
    },
    setMuted(next) {
      muted = next;
      if (next) {
        stopAll();
        return;
      }
      if (ctx && master) {
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues?.(now);
        master.gain.setValueAtTime(1, now);
        master.gain.value = 1;
      }
    },
    stopAll,
    dispose() {
      if (disposed) return;
      disposed = true;
      removeListeners();
      stopAll();
      if (ctx?.close) {
        Promise.resolve(ctx.close()).catch(() => undefined);
      }
      ctx = null;
      master = null;
    },
  };
}

/** Shared no-op player for isolated renders without sound wiring. */
export const SILENT_SOUND: SoundPlayer = {
  muted: true,
  unlocked: false,
  unlock: () => undefined,
  play: () => undefined,
  setMuted: () => undefined,
  stopAll: () => undefined,
  dispose: () => undefined,
};

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MuteToggle } from '../components/MuteToggle';
import { createSoundPlayer } from './sound';
import type { AudioContextLike, AudioParamLike, GainNodeLike, OscillatorNodeLike, SoundCue } from './sound';

interface RecordedOsc {
  type: OscillatorType;
  startFreq: number | null;
  endFreq: number | null;
  startedAt: number | undefined;
  stoppedAt: number | undefined;
  stoppedImmediately: boolean;
  disconnected: boolean;
  node: OscillatorNodeLike;
}

interface FakeAudioRig {
  createContext: ReturnType<typeof vi.fn<() => AudioContextLike>>;
  contexts: FakeContext[];
}

interface FakeContext {
  ctx: AudioContextLike;
  masterGains: GainNodeLike[];
  oscillators: RecordedOsc[];
  resume: ReturnType<typeof vi.fn<() => Promise<void>>>;
  advanceTime: (dt: number) => void;
}

function makeParam(initial: number, onSet?: (v: number, t: number) => void, onRamp?: (v: number, t: number) => void): AudioParamLike {
  const param: AudioParamLike = {
    value: initial,
    setValueAtTime(v, t) {
      param.value = v;
      onSet?.(v, t);
    },
    linearRampToValueAtTime(v, t) {
      param.value = v;
      onRamp?.(v, t);
    },
    exponentialRampToValueAtTime(v, t) {
      param.value = v;
      onRamp?.(v, t);
    },
    cancelScheduledValues() {
      // No-op in fake.
    },
  };
  return param;
}

function createFakeAudioRig(initialState: 'running' | 'suspended' = 'running'): FakeAudioRig {
  const contexts: FakeContext[] = [];
  const createContext = vi.fn<() => AudioContextLike>(() => {
    let time = 10;
    const masterGains: GainNodeLike[] = [];
    const oscillators: RecordedOsc[] = [];
    const resume = vi.fn<() => Promise<void>>(() => Promise.resolve());

    const ctx: AudioContextLike = {
      get currentTime() {
        return time;
      },
      state: initialState,
      destination: { kind: 'destination' },
      resume,
      createGain() {
        const gainNode: GainNodeLike = {
          gain: makeParam(1),
          connect(dest) {
            if (dest === ctx.destination) masterGains.push(gainNode);
            return dest;
          },
          disconnect: vi.fn(),
        };
        return gainNode;
      },
      createOscillator() {
        const rec: RecordedOsc = {
          type: 'sine',
          startFreq: null,
          endFreq: null,
          startedAt: undefined,
          stoppedAt: undefined,
          stoppedImmediately: false,
          disconnected: false,
          node: null as unknown as OscillatorNodeLike,
        };
        const osc: OscillatorNodeLike = {
          get type() {
            return rec.type;
          },
          set type(next: OscillatorType) {
            rec.type = next;
          },
          frequency: makeParam(
            440,
            (v) => {
              if (rec.startFreq === null) rec.startFreq = v;
            },
            (v) => {
              rec.endFreq = v;
            }
          ),
          connect: (dest) => dest,
          disconnect() {
            rec.disconnected = true;
          },
          start(when) {
            rec.startedAt = when;
          },
          stop(when) {
            if (rec.stoppedAt !== undefined) rec.stoppedImmediately = true;
            rec.stoppedAt = when;
          },
          onended: null,
        };
        rec.node = osc;
        oscillators.push(rec);
        return osc;
      },
    };

    contexts.push({
      ctx,
      masterGains,
      oscillators,
      resume,
      advanceTime: (dt) => {
        time += dt;
      },
    });
    return ctx;
  });

  return { createContext, contexts };
}

afterEach(cleanup);

describe('Web Audio sound synthesizer', () => {
  it('AC-91 constructs no AudioContext and plays nothing before the first user gesture', () => {
    const rig = createFakeAudioRig();
    const sound = createSoundPlayer({ createContext: rig.createContext, gestureTarget: null });

    expect(rig.createContext).not.toHaveBeenCalled();
    expect(sound.unlocked).toBe(false);

    for (const cue of ['place', 'rotate', 'remove', 'run', 'solve'] as const) {
      sound.play(cue);
    }

    expect(rig.createContext).not.toHaveBeenCalled();
    expect(rig.contexts).toHaveLength(0);
    sound.dispose();
  });

  it('AC-91 lazily creates one AudioContext on the first user gesture and plays a distinct cue per action', () => {
    const rig = createFakeAudioRig('suspended');
    const target = new EventTarget();
    const sound = createSoundPlayer({ createContext: rig.createContext, gestureTarget: target });

    // Before gesture, playing is ignored.
    sound.play('place');
    expect(rig.createContext).not.toHaveBeenCalled();

    // First user gesture arrives.
    target.dispatchEvent(new Event('pointerdown'));
    expect(sound.unlocked).toBe(true);
    expect(rig.createContext).not.toHaveBeenCalled(); // still lazy until a cue plays

    const cues: SoundCue[] = ['place', 'rotate', 'remove', 'run', 'solve'];
    const signatures: string[] = [];

    for (const cue of cues) {
      const prevCount = rig.contexts[0]?.oscillators.length ?? 0;
      sound.play(cue);
      expect(rig.createContext).toHaveBeenCalledTimes(1);
      const fake = rig.contexts[0];
      expect(fake).toBeDefined();
      const added = fake!.oscillators.slice(prevCount);
      expect(added.length).toBeGreaterThanOrEqual(1);
      for (const osc of added) {
        expect(osc.startedAt).toBeDefined();
        expect(osc.stoppedAt).toBeGreaterThan(osc.startedAt!);
      }
      signatures.push(
        added.map((o) => `${o.type}:${o.startFreq}->${o.endFreq ?? o.startFreq}`).join('|')
      );
    }

    expect(rig.contexts[0]?.resume).toHaveBeenCalled();
    // Every action has its own distinct cue signature.
    expect(new Set(signatures).size).toBe(cues.length);
    sound.dispose();
  });

  it('AC-92 silences active sound immediately when muted and stops further playback until unmuted', () => {
    const rig = createFakeAudioRig();
    const sound = createSoundPlayer({ createContext: rig.createContext, gestureTarget: null });
    sound.unlock();

    sound.play('solve');
    const fake = rig.contexts[0]!;
    expect(fake.oscillators.length).toBeGreaterThan(0);
    expect(fake.masterGains[0]?.gain.value).toBe(1);

    // Muting while solve is playing cuts master gain to 0 and stops active oscillators at once.
    sound.setMuted(true);
    expect(sound.muted).toBe(true);
    expect(fake.masterGains[0]?.gain.value).toBe(0);
    expect(fake.oscillators.every((o) => o.stoppedImmediately && o.disconnected)).toBe(true);

    // Subsequent cues while muted emit no new oscillators.
    const countWhileMuted = fake.oscillators.length;
    sound.play('place');
    sound.play('run');
    expect(fake.oscillators.length).toBe(countWhileMuted);

    // Unmuting restores playback.
    sound.setMuted(false);
    expect(sound.muted).toBe(false);
    expect(fake.masterGains[0]?.gain.value).toBe(1);
    sound.play('place');
    expect(fake.oscillators.length).toBe(countWhileMuted + 1);
    sound.dispose();
  });

  it('handles missing or invalid AudioContext gracefully without throwing', () => {
    const sound = createSoundPlayer({ createContext: () => null, gestureTarget: null });
    sound.unlock();
    expect(() => {
      sound.play('place');
      sound.setMuted(true);
      sound.setMuted(false);
      sound.stopAll();
      sound.dispose();
    }).not.toThrow();
  });
});

describe('MuteToggle component', () => {
  it('AC-92 exposes accessible state and calls onToggle when clicked', () => {
    const onToggle = vi.fn();
    const { rerender } = render(createElement(MuteToggle, { muted: false, onToggle }));
    const button = screen.getByRole('button', { name: 'Mute sound' });
    expect(button.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(button);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(createElement(MuteToggle, { muted: true, onToggle }));
    expect(screen.getByRole('button', { name: 'Mute sound' }).getAttribute('aria-pressed')).toBe('true');
  });
});

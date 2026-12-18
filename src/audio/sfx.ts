import type { Recording } from './files';

// Tiny sound effects synthesised with WebAudio: no audio files to download. The Playgama build plays the
// same sounds recorded to files (tools/record-audio), as its rules require.

export type SoundId = 'pickup' | 'drop' | 'cash' | 'upgrade' | 'warn' | 'horn' | 'objective' | 'chunk' | 'pop' | 'combo' | 'full';

interface Note {
  /** Start and end frequency in Hz (a slide when they differ). */
  from: number;
  to: number;
  /** Seconds after the sound starts. */
  at: number;
  duration: number;
  wave: OscillatorType;
  volume: number;
}

export const SOUND_IDS = ['pickup', 'drop', 'cash', 'upgrade', 'warn', 'horn', 'objective', 'chunk', 'pop', 'combo', 'full'] as const satisfies readonly SoundId[];

const SOUNDS: Readonly<Record<SoundId, readonly Note[]>> = {
  pickup: [{ from: 520, to: 780, at: 0, duration: 0.06, wave: 'square', volume: 0.05 }],
  drop: [{ from: 420, to: 260, at: 0, duration: 0.06, wave: 'square', volume: 0.05 }],
  cash: [
    { from: 988, to: 988, at: 0, duration: 0.05, wave: 'square', volume: 0.05 },
    { from: 1319, to: 1319, at: 0.05, duration: 0.08, wave: 'square', volume: 0.05 },
  ],
  upgrade: [
    { from: 523, to: 523, at: 0, duration: 0.08, wave: 'triangle', volume: 0.12 },
    { from: 659, to: 659, at: 0.08, duration: 0.08, wave: 'triangle', volume: 0.12 },
    { from: 784, to: 784, at: 0.16, duration: 0.08, wave: 'triangle', volume: 0.12 },
    { from: 1047, to: 1047, at: 0.24, duration: 0.18, wave: 'triangle', volume: 0.12 },
  ],
  warn: [
    { from: 220, to: 180, at: 0, duration: 0.12, wave: 'sawtooth', volume: 0.06 },
    { from: 220, to: 180, at: 0.15, duration: 0.12, wave: 'sawtooth', volume: 0.06 },
  ],
  horn: [
    { from: 330, to: 330, at: 0, duration: 0.18, wave: 'square', volume: 0.05 },
    { from: 277, to: 277, at: 0.22, duration: 0.25, wave: 'square', volume: 0.05 },
  ],
  objective: [
    { from: 784, to: 784, at: 0, duration: 0.1, wave: 'triangle', volume: 0.12 },
    { from: 1175, to: 1175, at: 0.1, duration: 0.22, wave: 'triangle', volume: 0.12 },
  ],
  chunk: [{ from: 140, to: 70, at: 0, duration: 0.07, wave: 'triangle', volume: 0.07 }],
  // A rubbery pop, a low thump for weight, and a bright metallic clink on top.
  pop: [
    { from: 520, to: 1040, at: 0, duration: 0.06, wave: 'square', volume: 0.05 },
    { from: 180, to: 90, at: 0, duration: 0.07, wave: 'sine', volume: 0.12 },
    { from: 2640, to: 2500, at: 0.035, duration: 0.05, wave: 'triangle', volume: 0.04 },
  ],
  // A rising sparkle, for the end of a long run of pick-ups.
  combo: [
    { from: 1047, to: 1047, at: 0, duration: 0.06, wave: 'triangle', volume: 0.08 },
    { from: 1319, to: 1319, at: 0.06, duration: 0.06, wave: 'triangle', volume: 0.08 },
    { from: 1568, to: 1568, at: 0.12, duration: 0.06, wave: 'triangle', volume: 0.08 },
    { from: 2093, to: 2093, at: 0.18, duration: 0.16, wave: 'triangle', volume: 0.08 },
  ],
  // A dull, flat thunk: hands full.
  full: [
    { from: 150, to: 110, at: 0, duration: 0.09, wave: 'square', volume: 0.05 },
    { from: 150, to: 110, at: 0.11, duration: 0.09, wave: 'square', volume: 0.05 },
  ],
};

/** A sound's recording: name in the build. */
export function soundFile(id: SoundId): string {
  return `sfx-${id}.mp3`;
}

/** How long sound `id` lasts, in seconds. */
export function soundSeconds(id: SoundId): number {
  return Math.max(...SOUNDS[id].map((n) => n.at + n.duration)) + 0.03;
}

/** Plays sound `id` at `now` into `out`; `pitch` scales every frequency. Shared with the recorder. */
export function playSound(ctx: BaseAudioContext, id: SoundId, now: number, out: AudioNode, pitch = 1): void {
  for (const note of SOUNDS[id]) {
    const start = now + note.at;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = note.wave;
    osc.frequency.setValueAtTime(note.from * pitch, start);
    if (note.to !== note.from) osc.frequency.exponentialRampToValueAtTime(note.to * pitch, start + note.duration);
    gain.gain.setValueAtTime(note.volume, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + note.duration);
    osc.connect(gain).connect(out);
    osc.start(start);
    osc.stop(start + note.duration + 0.02);
  }
}

/** Minimum gap between two plays of the same sound, so fast transfers don't turn into a buzz. */
const MIN_GAP_S = 0.06;

/**
 * Plays the synthesised sounds. The AudioContext starts on the first tap or key press, as browsers
 * (iOS especially) require, and is resumed on later gestures if the browser suspended it.
 */
export class Sfx {
  private ctx: AudioContext | null = null;
  private readonly lastPlayed = new Map<SoundId, number>();

  /**
   * With `files` (the recordings, see soundFile), plays those instead of synthesising; a pitch other than 1
   * plays the recording faster or slower.
   */
  constructor(
    private readonly muted: () => boolean,
    private readonly files?: (id: SoundId) => Recording | undefined,
  ) {
    const unlock = () => this.unlock();
    // Capture phase: menus and buttons stop their taps from reaching the joystick, but not this.
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    window.addEventListener('touchend', unlock, true);
  }

  /** Plays a sound; `pitch` scales every frequency (1 = as written). */
  play(id: SoundId, pitch = 1): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.muted()) return;
    const now = ctx.currentTime;
    if (now - (this.lastPlayed.get(id) ?? -1) < MIN_GAP_S) return;
    this.lastPlayed.set(id, now);

    if (!this.files) {
      playSound(ctx, id, now, ctx.destination, pitch);
      return;
    }
    const recording = this.files(id);
    if (!recording) return;
    const source = ctx.createBufferSource();
    source.buffer = recording.buffer;
    source.playbackRate.value = pitch;
    source.connect(ctx.destination);
    source.start(now, recording.offset);
  }

  /** The audio context, once the first tap or key press has started it (the music plays through it too). */
  get context(): AudioContext | null {
    return this.ctx;
  }

  private unlock(): void {
    try {
      this.ctx ??= new AudioContext();
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      // No WebAudio: the game simply stays silent.
    }
  }
}

// Background music, synthesised with WebAudio like the sound effects. A mellow title theme for the main
// menu, and four loops for play: one is picked at random, and each time it comes round to its start it
// closes on a held chord and a different one fades in. Menu and game cross-fade. The Playgama build plays
// the same songs recorded to files (tools/record-audio), as its rules require.

import type { Recording } from './files';

/** Loudness of the whole mix: well under the sound effects. */
const VOLUME = 0.32;
/** How far ahead notes are scheduled, and how often the scheduler wakes. */
const LOOKAHEAD_S = 0.35;
const TICK_MS = 100;
const FADE_S = 0.6;
/** Menu ↔ game: how long one song fades out while the other fades in. */
const CROSS_S = 1.8;
/** In play, a finished song's closing chord rings this long; the next song fades in over SONG_FADE_IN_S. */
const RING_S = 3;
const SONG_FADE_IN_S = 2.5;

/** What's playing: the menu's theme, or the game's songs at random. */
export type SongId = 'menu' | 'game';
export type TrackId = 'menu' | 'yard' | 'workshop' | 'nightShift' | 'conveyor';

/** The game's songs, played in random order. */
export const GAME_TRACKS: readonly TrackId[] = ['yard', 'workshop', 'nightShift', 'conveyor'];

interface Song {
  bpm: number;
  /** One chord per bar: bass root and the tones the arpeggio or pad uses (MIDI note numbers). */
  chords: readonly { root: number; tones: readonly number[] }[];
  /** The tune, eight eighths per bar (0 = rest); null bars have no tune. */
  melody: readonly (readonly number[] | null)[];
  /** 'pluck': an arpeggio walking the chord; 'pad': the chord held softly through the bar. */
  harmony: 'pluck' | 'pad';
  tuneWave: OscillatorType;
  tuneVolume: number;
  kick: boolean;
  hatVolume: number;
}

const C_AM_F_G = [
  { root: 36, tones: [60, 64, 67, 72] }, // C
  { root: 33, tones: [57, 60, 64, 69] }, // Am
  { root: 29, tones: [53, 57, 60, 65] }, // F
  { root: 31, tones: [55, 59, 62, 67] }, // G
];

const GAME_A = [
  [72, 0, 76, 0, 79, 0, 76, 74],
  [72, 0, 0, 69, 72, 0, 74, 0],
  [77, 0, 76, 0, 74, 0, 72, 0],
  [74, 0, 71, 0, 67, 0, 0, 0],
];
const GAME_B = [
  [67, 0, 72, 0, 74, 76, 0, 72],
  [69, 0, 72, 0, 76, 0, 74, 72],
  [72, 0, 69, 0, 65, 0, 69, 72],
  [74, 76, 74, 71, 67, 0, 0, 0],
];

/** The title theme: a slow, warm Fmaj7 · Em7 · Dm7 · Cmaj7 walk down, with a gentle tune over it. */
const MENU_CHORDS = [
  { root: 29, tones: [53, 57, 60, 64] }, // Fmaj7
  { root: 28, tones: [52, 55, 59, 62] }, // Em7
  { root: 26, tones: [50, 53, 57, 60] }, // Dm7
  { root: 24, tones: [48, 52, 55, 59] }, // Cmaj7
];
const MENU_A = [
  [76, 0, 0, 77, 76, 0, 72, 0],
  [74, 0, 0, 0, 71, 0, 72, 74],
  [72, 0, 0, 74, 72, 0, 69, 0],
  [67, 0, 0, 0, 0, 0, 0, 0],
];
const MENU_B = [
  [72, 0, 76, 0, 79, 0, 77, 76],
  [74, 0, 0, 0, 79, 0, 76, 0],
  [77, 0, 76, 0, 74, 0, 72, 69],
  [71, 0, 0, 0, 72, 0, 0, 0],
];

/** "Workshop": G major, brisk, a bright square-wave tune over G · Em · C · D. */
const G_EM_C_D = [
  { root: 31, tones: [55, 59, 62, 67] }, // G
  { root: 28, tones: [52, 55, 59, 64] }, // Em
  { root: 36, tones: [60, 64, 67, 72] }, // C
  { root: 26, tones: [50, 54, 57, 62] }, // D
];
const WORKSHOP_A = [
  [79, 0, 74, 0, 71, 74, 0, 79],
  [76, 0, 71, 0, 67, 0, 71, 0],
  [72, 0, 76, 0, 79, 0, 76, 72],
  [74, 0, 78, 0, 74, 0, 0, 0],
];
const WORKSHOP_B = [
  [67, 71, 74, 0, 79, 0, 78, 76],
  [76, 0, 74, 0, 71, 0, 67, 0],
  [72, 0, 74, 0, 76, 0, 79, 0],
  [78, 0, 74, 0, 79, 0, 0, 0],
];

/** "Night shift": A minor, a little slower, a softer triangle tune over Am · F · C · G. */
const AM_F_C_G = [
  { root: 33, tones: [57, 60, 64, 69] }, // Am
  { root: 29, tones: [53, 57, 60, 65] }, // F
  { root: 36, tones: [60, 64, 67, 72] }, // C
  { root: 31, tones: [55, 59, 62, 67] }, // G
];
const NIGHT_A = [
  [76, 0, 0, 72, 69, 0, 72, 74],
  [77, 0, 76, 0, 72, 0, 0, 0],
  [76, 0, 79, 0, 76, 72, 0, 76],
  [74, 0, 71, 0, 67, 0, 0, 0],
];
const NIGHT_B = [
  [69, 72, 76, 0, 81, 0, 79, 76],
  [77, 0, 0, 76, 72, 0, 69, 0],
  [72, 0, 76, 0, 79, 0, 81, 79],
  [74, 0, 0, 71, 74, 0, 0, 0],
];

/** "Conveyor": F major, the fastest, a busy square-wave tune over F · Dm · B♭ · C. */
const F_DM_BB_C = [
  { root: 29, tones: [53, 57, 60, 65] }, // F
  { root: 26, tones: [50, 53, 57, 62] }, // Dm
  { root: 34, tones: [58, 62, 65, 70] }, // Bb
  { root: 36, tones: [60, 64, 67, 72] }, // C
];
const CONVEYOR_A = [
  [72, 0, 69, 72, 77, 0, 76, 72],
  [74, 0, 0, 72, 69, 0, 65, 0],
  [70, 0, 74, 0, 77, 0, 74, 70],
  [72, 0, 76, 0, 72, 0, 0, 0],
];
const CONVEYOR_B = [
  [77, 76, 74, 72, 69, 0, 72, 0],
  [74, 0, 77, 0, 74, 0, 69, 0],
  [70, 0, 72, 74, 77, 0, 74, 0],
  [76, 0, 79, 0, 77, 0, 0, 0],
];

const SONGS: Readonly<Record<TrackId, Song>> = {
  // Each game song is 16 bars: tune, answer, a breather with no tune, answer again.
  yard: {
    bpm: 100,
    chords: C_AM_F_G,
    melody: [...GAME_A, ...GAME_B, null, null, null, null, ...GAME_B],
    harmony: 'pluck',
    tuneWave: 'square',
    tuneVolume: 0.07,
    kick: true,
    hatVolume: 0.08,
  },
  workshop: {
    bpm: 112,
    chords: G_EM_C_D,
    melody: [...WORKSHOP_A, ...WORKSHOP_B, null, null, null, null, ...WORKSHOP_A],
    harmony: 'pluck',
    tuneWave: 'square',
    tuneVolume: 0.065,
    kick: true,
    hatVolume: 0.09,
  },
  nightShift: {
    bpm: 92,
    chords: AM_F_C_G,
    melody: [...NIGHT_A, ...NIGHT_B, null, null, null, null, ...NIGHT_B],
    harmony: 'pluck',
    tuneWave: 'triangle',
    tuneVolume: 0.13,
    kick: true,
    hatVolume: 0.06,
  },
  conveyor: {
    bpm: 120,
    chords: F_DM_BB_C,
    melody: [...CONVEYOR_A, ...CONVEYOR_B, null, null, null, null, ...CONVEYOR_B],
    harmony: 'pluck',
    tuneWave: 'square',
    tuneVolume: 0.06,
    kick: true,
    hatVolume: 0.09,
  },
  menu: {
    bpm: 84,
    chords: MENU_CHORDS,
    melody: [...MENU_A, ...MENU_B, null, null, null, null],
    harmony: 'pad',
    tuneWave: 'triangle',
    tuneVolume: 0.12,
    kick: false,
    hatVolume: 0.035,
  },
};

/** A random game song, not `not` (so the next one is always a change). */
function randomTrack(not?: TrackId): TrackId {
  const choices = GAME_TRACKS.filter((t) => t !== not);
  return choices[Math.floor(Math.random() * choices.length)]!;
}

/**
 * An equal-power fade from silence up to `to`, or from `to` down to silence: as one song fades out and the
 * other in, the two together stay about as loud as either alone, with no dip in the middle.
 */
function fadeCurve(to: number, way: 'in' | 'out'): Float32Array {
  const curve = new Float32Array(32);
  for (let i = 0; i < curve.length; i++) {
    const k = i / (curve.length - 1);
    curve[i] = to * (way === 'in' ? Math.sin((k * Math.PI) / 2) : Math.cos((k * Math.PI) / 2));
  }
  return curve;
}

function hz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

// ---- The instruments, shared by the live player and the recorder (tools/record-audio) ----

/** One eighth note of `track`, in seconds. */
export function eighthOf(track: TrackId): number {
  return 60 / SONGS[track].bpm / 2;
}

/** How long `track` takes to come round to its start, in seconds. */
export function loopSeconds(track: TrackId): number {
  return SONGS[track].melody.length * 8 * eighthOf(track);
}

/** Half a second of white noise, for the hi-hat. */
export function makeNoise(ctx: BaseAudioContext): AudioBuffer {
  const noise = ctx.createBuffer(1, Math.round(ctx.sampleRate / 2), ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return noise;
}

/** Every instrument's notes for eighth `step` of `track`, at `at`. */
export function playStep(ctx: BaseAudioContext, noise: AudioBuffer, track: TrackId, step: number, at: number, out: AudioNode): void {
  const song = SONGS[track];
  const eighth = eighthOf(track);
  const bar = Math.floor(step / 8);
  const beat = step % 8;
  const chord = song.chords[bar % song.chords.length]!;
  if (song.harmony === 'pluck') {
    // Bass on the beats, the octave bouncing on the off-beats of beats 2 and 4; a plucked arpeggio.
    if (beat % 4 === 0) note(ctx, hz(chord.root), at, eighth * 1.6, 'triangle', 0.5, 0.01, out);
    if (beat % 4 === 3) note(ctx, hz(chord.root + 12), at, eighth * 0.7, 'triangle', 0.3, 0.01, out);
    const walk = [0, 1, 2, 3, 2, 1, 2, 1][beat]!;
    note(ctx, hz(chord.tones[walk]!), at, eighth * 0.8, 'triangle', 0.14, 0.01, out);
  } else if (beat === 0) {
    // A long, soft bass note and the chord held through the bar, swelling in.
    note(ctx, hz(chord.root + 12), at, eighth * 8, 'sine', 0.42, 0.05, out);
    for (const tone of chord.tones) note(ctx, hz(tone), at, eighth * 7.8, 'triangle', 0.045, 0.35, out);
  }
  const tune = song.melody[bar]?.[beat];
  if (tune) note(ctx, hz(tune), at, eighth * (song.harmony === 'pad' ? 2.4 : 1.4), song.tuneWave, song.tuneVolume, 0.01, out);
  if (song.kick && (beat === 0 || beat === 4)) kick(ctx, at, out);
  if (beat % 2 === 1) hat(ctx, noise, at, song.hatVolume, out);
}

/** A song's close: its home chord and bass, held and dying away over RING_S, with a last soft kick. */
export function playEnding(ctx: BaseAudioContext, track: TrackId, at: number, out: AudioNode): void {
  const song = SONGS[track];
  const home = song.chords[0]!;
  note(ctx, hz(home.root), at, RING_S, 'triangle', 0.45, 0.01, out);
  note(ctx, hz(home.root + 12), at, RING_S, 'sine', 0.25, 0.02, out);
  for (const tone of home.tones) note(ctx, hz(tone), at, RING_S, 'triangle', 0.07, 0.02, out);
  if (song.kick) kick(ctx, at, out);
  // The tune lands on the chord's top note, an octave up from where the arpeggio sits.
  note(ctx, hz(home.tones[0]! + 12), at, eighthOf(track) * 4, song.tuneWave, song.tuneVolume, 0.01, out);
}

function note(ctx: BaseAudioContext, freq: number, at: number, duration: number, wave: OscillatorType, volume: number, attack: number, out: AudioNode): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, at);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  osc.connect(gain).connect(out);
  osc.start(at);
  osc.stop(at + duration + 0.02);
}

function kick(ctx: BaseAudioContext, at: number, out: AudioNode): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.setValueAtTime(120, at);
  osc.frequency.exponentialRampToValueAtTime(45, at + 0.12);
  gain.gain.setValueAtTime(0.45, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
  osc.connect(gain).connect(out);
  osc.start(at);
  osc.stop(at + 0.18);
}

function hat(ctx: BaseAudioContext, noise: AudioBuffer, at: number, volume: number, out: AudioNode): void {
  const source = ctx.createBufferSource();
  source.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = 7000;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.04);
  source.connect(filter).connect(gain).connect(out);
  source.start(at);
  source.stop(at + 0.05);
}

// ---- Recorded songs (the Playgama build: its rules want audio files, not synthesised sound) ----

/**
 * The recorder writes the songs this much quieter than they're played (the mix peaks above 1 before the
 * master volume, which a file can't hold); the player turns them back up by as much.
 */
export const RECORD_GAIN = 0.5;
/** The menu theme's file is one seamless loop; a game song's file is the song once, then its ending. */
export const MUSIC_FILES: Readonly<Record<TrackId, string>> = {
  menu: 'music-menu.mp3',
  yard: 'music-yard.mp3',
  workshop: 'music-workshop.mp3',
  nightShift: 'music-night-shift.mp3',
  conveyor: 'music-conveyor.mp3',
};
/** A game song's file runs this long past its loop: the ending chord ringing out. */
export const ENDING_TAIL_S = RING_S + 0.1;

/** One song playing on its own channel, so two can overlap while one fades out and the other in. */
interface Voice {
  track: TrackId;
  gain: GainNode;
  /** Next eighth to schedule, counted from the start of the loop, and when it plays (with files: when the file starts). */
  step: number;
  nextAt: number;
  /** No more notes from this time on (it's fading out); the voice is dropped once past it. */
  stopAt: number;
  /** With files: the playing file. */
  source?: AudioBufferSourceNode;
}

/**
 * Plays the songs through the sound effects' AudioContext once it exists (after the first tap or key).
 * Muting fades it out; it pauses while the tab is hidden. Changes are smooth: menu and game cross-fade, and
 * in play a song that comes round to its end closes on a held chord while the next fades in under it.
 * With `files` (the recorded songs, see MUSIC_FILES) it plays those instead of synthesising, the same way.
 */
export class Music {
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private mood: SongId = 'game';
  /** The track to start with (before the context exists) and the voices playing. */
  private track: TrackId = randomTrack();
  private voices: Voice[] = [];
  private wasMuted = true;

  constructor(
    private readonly context: () => AudioContext | null,
    private readonly muted: () => boolean,
    private readonly files?: (track: TrackId) => Recording | undefined,
  ) {
    setInterval(() => this.tick(), TICK_MS);
  }

  /** Switches between the main menu's theme and the game's songs (a random one), cross-fading. */
  setSong(id: SongId): void {
    if (id === this.mood) return;
    this.mood = id;
    this.track = id === 'menu' ? 'menu' : randomTrack(this.track);
    const ctx = this.context();
    if (!ctx || !this.master) return;
    const now = ctx.currentTime;
    for (const v of this.voices) this.fadeOut(v, now, CROSS_S);
    this.voices.push(this.voice(ctx, this.track, now + 0.05, CROSS_S));
  }

  private tick(): void {
    const ctx = this.context();
    if (!ctx || ctx.state !== 'running') return;
    if (!this.master) this.setUp(ctx);
    const master = this.master!;
    const now = ctx.currentTime;
    const muted = this.muted() || document.hidden;
    if (muted !== this.wasMuted) {
      this.wasMuted = muted;
      master.gain.cancelScheduledValues(now);
      master.gain.setTargetAtTime(muted ? 0 : VOLUME, now, FADE_S / 3);
      // Coming back, carry on from where the music is now rather than catching up on missed notes.
      // (A file keeps playing silently meanwhile, so its timing stands.)
      if (!muted) for (const v of this.voices) if (!v.source) v.nextAt = Math.max(v.nextAt, now + 0.05);
    }
    if (muted) return;
    for (const v of [...this.voices]) {
      if (this.files) this.playFile(ctx, v, now);
      else this.playNotes(ctx, v, now);
      // Done: past its last note and its fade.
      if (v.stopAt !== Infinity && now > v.stopAt + RING_S + 0.5) {
        v.source?.stop();
        v.gain.disconnect();
        this.voices.splice(this.voices.indexOf(v), 1);
      }
    }
  }

  /** Synthesised: schedules the voice's notes a little ahead. */
  private playNotes(ctx: AudioContext, v: Voice, now: number): void {
    while (v.nextAt < now + LOOKAHEAD_S && v.nextAt < v.stopAt) {
      playStep(ctx, this.noise!, v.track, v.step, v.nextAt, v.gain);
      v.step = (v.step + 1) % (SONGS[v.track].melody.length * 8);
      v.nextAt += eighthOf(v.track);
      // In play, when a song comes round to its start it closes on its home chord, held and fading, and
      // a different song fades in under it a bar later.
      if (v.step === 0 && this.mood === 'game' && v.stopAt === Infinity) {
        playEnding(ctx, v.track, v.nextAt, v.gain);
        this.next(ctx, v, v.nextAt);
      }
    }
  }

  /** Recorded: starts the voice's file once it has loaded; a game song's file ends with its own ending. */
  private playFile(ctx: AudioContext, v: Voice, now: number): void {
    if (!v.source) {
      if (v.stopAt !== Infinity) return;
      const recording = this.files!(v.track);
      // Not loaded yet: start it once it is, from its beginning.
      if (!recording) {
        v.nextAt = Math.max(v.nextAt, now + 0.05);
        return;
      }
      v.source = ctx.createBufferSource();
      v.source.buffer = recording.buffer;
      if (v.track === 'menu') {
        // The menu theme's file is exactly one loop, after any lead-in the decoder left. (Chrome trims the
        // encoder's lead-in itself, and the theme starts quietly enough to look like one: never let the
        // loop run past the file's end.)
        const loop = loopSeconds('menu');
        v.source.loop = true;
        v.source.loopStart = Math.max(0, Math.min(recording.offset, recording.buffer.duration - loop));
        v.source.loopEnd = v.source.loopStart + loop;
      }
      v.source.connect(v.gain);
      v.nextAt = Math.max(v.nextAt, now);
      v.source.start(v.nextAt, v.source.loop ? v.source.loopStart : recording.offset);
    }
    const end = v.nextAt + loopSeconds(v.track);
    if (!v.source.loop && this.mood === 'game' && v.stopAt === Infinity && end < now + LOOKAHEAD_S) this.next(ctx, v, end);
  }

  /** `v` comes to its end at `end` (its ending rings on): a different game song fades in a bar later. */
  private next(ctx: AudioContext, v: Voice, end: number): void {
    v.stopAt = end;
    this.track = randomTrack(v.track);
    this.voices.push(this.voice(ctx, this.track, end + eighthOf(v.track) * 6, SONG_FADE_IN_S));
  }

  private setUp(ctx: AudioContext): void {
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);
    let out: AudioNode = this.master;
    if (this.files) {
      // The files were recorded quieter (RECORD_GAIN): turn them back up.
      const boost = ctx.createGain();
      boost.gain.value = 1 / RECORD_GAIN;
      boost.connect(this.master);
      out = boost;
    } else {
      this.noise = makeNoise(ctx);
    }
    this.out = out;
    this.voices.push(this.voice(ctx, this.track, ctx.currentTime + 0.1, 0));
  }

  /** Where the voices play into. */
  private out: AudioNode | null = null;

  /** A new voice for `track`, starting at `at` and fading in over `fade` seconds (0: at once). */
  private voice(ctx: AudioContext, track: TrackId, at: number, fade: number): Voice {
    const gain = ctx.createGain();
    gain.connect(this.out!);
    if (fade > 0) {
      gain.gain.value = 0;
      gain.gain.setValueCurveAtTime(fadeCurve(1, 'in'), at, fade);
    }
    return { track, gain, step: 0, nextAt: at, stopAt: Infinity };
  }

  /** Fades a voice out from `at` over `fade` seconds, and stops its notes there. */
  private fadeOut(v: Voice, at: number, fade: number): void {
    const from = v.gain.gain.value;
    v.gain.gain.cancelScheduledValues(0);
    v.gain.gain.setValueCurveAtTime(fadeCurve(from, 'out'), at, fade);
    v.stopAt = Math.min(v.stopAt, at + fade);
  }
}

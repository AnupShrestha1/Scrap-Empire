// Background music, synthesised with WebAudio like the sound effects: a light, bouncy 16-bar loop in C
// major (bass, plucked arpeggios, a square-wave tune and soft drums). No audio files to download.

/** Beats per minute; the loop is written in eighth notes. */
const BPM = 100;
const EIGHTH_S = 60 / BPM / 2;
/** Loudness of the whole mix: well under the sound effects. */
const VOLUME = 0.32;
/** How far ahead notes are scheduled, and how often the scheduler wakes. */
const LOOKAHEAD_S = 0.35;
const TICK_MS = 100;
const FADE_S = 0.6;

/** One chord per bar: bass root and the tones the arpeggio walks through (MIDI note numbers). */
const CHORDS = [
  { root: 36, tones: [60, 64, 67, 72] }, // C
  { root: 33, tones: [57, 60, 64, 69] }, // Am
  { root: 29, tones: [53, 57, 60, 65] }, // F
  { root: 31, tones: [55, 59, 62, 67] }, // G
];

/** The tune, eight eighths per bar (0 = rest). Two phrases over the same four chords. */
const PHRASE_A = [
  [72, 0, 76, 0, 79, 0, 76, 74],
  [72, 0, 0, 69, 72, 0, 74, 0],
  [77, 0, 76, 0, 74, 0, 72, 0],
  [74, 0, 71, 0, 67, 0, 0, 0],
];
const PHRASE_B = [
  [67, 0, 72, 0, 74, 76, 0, 72],
  [69, 0, 72, 0, 76, 0, 74, 72],
  [72, 0, 69, 0, 65, 0, 69, 72],
  [74, 76, 74, 71, 67, 0, 0, 0],
];
/** 16 bars: tune, answer, a breather with no tune, answer again. */
const MELODY = [...PHRASE_A, ...PHRASE_B, null, null, null, null, ...PHRASE_B];
const BARS = MELODY.length;

function hz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

/**
 * Plays the loop through the sound effects' AudioContext once it exists (after the first tap or key).
 * Muting fades it out; it pauses while the tab is hidden.
 */
export class Music {
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  /** Next eighth to schedule, counted from the start of the loop, and when it plays. */
  private step = 0;
  private nextAt = 0;
  private wasMuted = true;

  constructor(
    private readonly context: () => AudioContext | null,
    private readonly muted: () => boolean,
  ) {
    setInterval(() => this.tick(), TICK_MS);
  }

  private tick(): void {
    const ctx = this.context();
    if (!ctx || ctx.state !== 'running') return;
    if (!this.master) this.setUp(ctx);
    const master = this.master!;
    const muted = this.muted() || document.hidden;
    if (muted !== this.wasMuted) {
      this.wasMuted = muted;
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setTargetAtTime(muted ? 0 : VOLUME, ctx.currentTime, FADE_S / 3);
      // Coming back, carry on from where the music is now rather than catching up on missed notes.
      if (!muted) this.nextAt = ctx.currentTime + 0.05;
    }
    if (muted) return;
    while (this.nextAt < ctx.currentTime + LOOKAHEAD_S) {
      this.schedule(ctx, this.step, this.nextAt);
      this.step = (this.step + 1) % (BARS * 8);
      this.nextAt += EIGHTH_S;
    }
  }

  private setUp(ctx: AudioContext): void {
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);
    // Half a second of white noise, for the hi-hat.
    this.noise = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.nextAt = ctx.currentTime + 0.1;
  }

  /** Every instrument's notes for one eighth. */
  private schedule(ctx: AudioContext, step: number, at: number): void {
    const bar = Math.floor(step / 8);
    const eighth = step % 8;
    const chord = CHORDS[bar % CHORDS.length]!;
    // Bass on the beats, the octave bouncing on the off-beats of beats 2 and 4.
    if (eighth % 4 === 0) this.note(ctx, hz(chord.root), at, EIGHTH_S * 1.6, 'triangle', 0.5);
    if (eighth % 4 === 3) this.note(ctx, hz(chord.root + 12), at, EIGHTH_S * 0.7, 'triangle', 0.3);
    // A plucked arpeggio up and down the chord.
    const walk = [0, 1, 2, 3, 2, 1, 2, 1][eighth]!;
    this.note(ctx, hz(chord.tones[walk]!), at, EIGHTH_S * 0.8, 'triangle', 0.14);
    // The tune.
    const tune = MELODY[bar]?.[eighth];
    if (tune) this.note(ctx, hz(tune), at, EIGHTH_S * 1.4, 'square', 0.07);
    // Drums: a soft kick on 1 and 3, a hat on the off-beats.
    if (eighth === 0 || eighth === 4) this.kick(ctx, at);
    if (eighth % 2 === 1) this.hat(ctx, at);
  }

  private note(ctx: AudioContext, freq: number, at: number, duration: number, wave: OscillatorType, volume: number): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(gain).connect(this.master!);
    osc.start(at);
    osc.stop(at + duration + 0.02);
  }

  private kick(ctx: AudioContext, at: number): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.setValueAtTime(120, at);
    osc.frequency.exponentialRampToValueAtTime(45, at + 0.12);
    gain.gain.setValueAtTime(0.45, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
    osc.connect(gain).connect(this.master!);
    osc.start(at);
    osc.stop(at + 0.18);
  }

  private hat(ctx: AudioContext, at: number): void {
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 7000;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.08, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.04);
    source.connect(filter).connect(gain).connect(this.master!);
    source.start(at);
    source.stop(at + 0.05);
  }
}

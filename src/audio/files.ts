// The recorded sounds and songs (the Playgama build: its rules want audio files, not synthesised sound).
// Fetched as soon as the game starts; decoded once the AudioContext exists (after the first tap or key).

/** Only the Playgama build ships and plays the recordings; elsewhere the game synthesises its sound. */
export const AUDIO_FILES = import.meta.env.MODE === 'playgama';

export interface Recording {
  buffer: AudioBuffer;
  /**
   * Where the sound starts in the file, in seconds: MP3 encoders put a few milliseconds of silence first,
   * which would delay every sound effect and leave a gap each time the menu theme loops.
   */
  offset: number;
}

/** Louder than this counts as sound. */
const SILENCE = 0.0005;

function leadIn(buffer: AudioBuffer): number {
  const data = buffer.getChannelData(0);
  const limit = Math.min(data.length, Math.round(buffer.sampleRate * 0.2));
  for (let i = 0; i < limit; i++) if (Math.abs(data[i]!) > SILENCE) return i / buffer.sampleRate;
  return 0;
}

export class Recordings {
  private readonly bytes = new Map<string, Promise<ArrayBuffer | null>>();
  private readonly ready = new Map<string, Recording>();
  private decoding = false;

  constructor(names: readonly string[]) {
    for (const name of names) {
      this.bytes.set(
        name,
        fetch(name)
          .then((r) => (r.ok ? r.arrayBuffer() : null))
          .catch(() => null),
      );
    }
  }

  /** A recording, once loaded and decoded (until then the game just stays quiet for that sound). */
  get(ctx: AudioContext | null, name: string): Recording | undefined {
    if (ctx && !this.decoding) this.decode(ctx);
    return this.ready.get(name);
  }

  private decode(ctx: AudioContext): void {
    this.decoding = true;
    for (const [name, bytes] of this.bytes) {
      void bytes
        .then((data) => (data ? ctx.decodeAudioData(data) : null))
        .then((buffer) => {
          if (buffer) this.ready.set(name, { buffer, offset: leadIn(buffer) });
        })
        .catch(() => {
          // A file that won't decode stays silent.
        });
    }
  }
}

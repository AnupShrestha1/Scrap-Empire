// Records the game's synthesised sounds and songs to WAV files, rendering them offline with the very code the
// game plays them with (src/audio). Opened by tools/record-audio.mjs, which saves the files and converts them
// to MP3 for the Playgama build.
import { ENDING_TAIL_S, GAME_TRACKS, MUSIC_FILES, RECORD_GAIN, loopSeconds, eighthOf, makeNoise, playEnding, playStep, type TrackId } from '../src/audio/music';
import { SOUND_IDS, playSound, soundFile, soundSeconds } from '../src/audio/sfx';

const RATE = 44100;
/**
 * Silence after each sound effect: Windows' MP3 encoder drops up to a tenth of a second from the end of
 * short files, which would cut the longer sounds off.
 */
const SFX_TAIL_S = 0.2;

/** 16-bit mono WAV. */
function wav(samples: Float32Array): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((x, i) => view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, x)) * 32767), true));
  return new Blob([view.buffer], { type: 'audio/wav' });
}

async function render(seconds: number, draw: (ctx: OfflineAudioContext, out: AudioNode) => void): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, Math.ceil(seconds * RATE), RATE);
  draw(ctx, ctx.destination);
  return (await ctx.startRendering()).getChannelData(0);
}

/** A song at RECORD_GAIN: `loops` times round, then (for a game song) its ending. */
async function song(track: TrackId, loops: number, ending: boolean): Promise<Float32Array> {
  const loop = loopSeconds(track);
  const steps = (loop / eighthOf(track)) | 0;
  const length = loop * loops + (ending ? ENDING_TAIL_S : 0);
  return render(length, (ctx, out) => {
    const gain = ctx.createGain();
    gain.gain.value = RECORD_GAIN;
    gain.connect(out);
    const noise = makeNoise(ctx);
    for (let i = 0; i < steps * loops; i++) playStep(ctx, noise, track, i % steps, i * eighthOf(track), gain);
    if (ending) playEnding(ctx, track, loop * loops, gain);
  });
}

async function save(name: string, samples: Float32Array): Promise<string> {
  const peak = samples.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
  const r = await fetch(`/__record?name=${encodeURIComponent(name.replace(/\.mp3$/, '.wav'))}`, { method: 'POST', body: wav(samples) });
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  return `${name}  ${(samples.length / RATE).toFixed(2)} s  peak ${peak.toFixed(3)}${peak > 0.99 ? '  CLIPPED' : ''}`;
}

async function main(): Promise<void> {
  const log = document.getElementById('log')!;
  const lines: string[] = [];
  const say = (s: string) => {
    lines.push(s);
    log.textContent = lines.join('\n');
  };
  for (const id of SOUND_IDS) say(await save(soundFile(id), await render(soundSeconds(id) + SFX_TAIL_S, (ctx, out) => playSound(ctx, id, 0, out))));
  // The menu theme loops: record it twice round and keep the second time, which starts with the first
  // time's notes still ringing, exactly as they ring into each new time round when it loops.
  const menu = await song('menu', 2, false);
  const loop = Math.round(loopSeconds('menu') * RATE);
  say(await save(MUSIC_FILES.menu, menu.slice(menu.length - loop)));
  for (const track of GAME_TRACKS) say(await save(MUSIC_FILES[track], await song(track, 1, true)));
  const done = await fetch('/__record/done', { method: 'POST' });
  say(done.ok ? `\n${await done.text()}\nDONE` : `\nconvert failed: ${await done.text()}`);
}

main().catch((e: unknown) => {
  document.getElementById('log')!.textContent += `\nFAILED: ${String(e)}`;
});

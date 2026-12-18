# Playgama submission

Added 2026-12-18. The CrazyGames build (`npm run build:cg`) is unchanged; Playgama has its own build.

## Build

- `npm run build:playgama` writes `dist-playgama/`. Zip its **contents** (not the folder) flat with 7-Zip:
  `cd dist-playgama && "/c/Program Files/7-Zip/7z.exe" a -tzip -mx=9 ../dist-playgama-upload.zip ./*`
- The zip has 60 files, about 1.0 MB zipped and 3.7 MB unpacked. Playgama's limit is 300 MB.
- `playgama-bridge.js` (Bridge SDK 2.5.3, the npm package `@playgama/bridge`) is the first script in `<head>`.
  It ships inside the zip because their rule 1.2.5 says the game loads nothing from outside the archive.
- `playgama-bridge-config.json` (source: `portal/playgama/`) sits next to `index.html`.
- To test locally, use the launch config "playgama-build" (`vite preview` of dist-playgama on port 5177). There Bridge runs as
  the `mock` platform: no ads, and storage kept in the browser.

## What the game does on Playgama (src/platform/playgama.ts)

| Requirement | How |
|---|---|
| Init Bridge first | `bridge.initialize()` before anything else (src/platform/index.ts) |
| Saves only through Bridge storage (3.2.1) | Every key is read in one `storage.get` at startup into memory; writes go to `storage.set` |
| Language from the platform (3.4.2) | `bridge.platform.language` (`?lang=` still overrides it for testing) |
| Loading progress, then `game_ready` | `setGameLoadingProgress` from the loading bar; `game_ready` once the loading screen is gone |
| Gameplay started/stopped | `gameplay_started` / `gameplay_stopped`, never twice in a row |
| Audio off / paused (3.3.4, 3.3.5) | Silent while `isAudioEnabled` is false, while the platform pauses the game, and during ads; `PAUSE_STATE_CHANGED` also freezes the yard |
| Interstitials (2.1.2, 2.1.3) | Only at natural pauses: PLAY on the main menu and CONTINUE in the settings window. Bridge decides how often; we add no cooldown |
| Rewarded (2.2.x) | The offline "double it" video, shown only if `isRewardedSupported`; paid only on the `rewarded` state; declining is always possible |
| Sound from audio files (3.3.2) | This build plays MP3 recordings of every sound and song (`portal/playgama/audio`, 16 files, 1.55 MB), not synthesised Web Audio. The CrazyGames build still synthesises and ships no audio files |
| No Esc key (1.5.2) | Esc does nothing in this build; P opens and closes settings, and the hints say "P" |

## Re-recording the audio

The recordings are made from the same code that synthesises the sounds (`src/audio/sfx.ts`,
`src/audio/music.ts`), so after changing a sound or a song, record again:

1. `npm run record:audio` (or the "record-audio" launch config), then open
   http://127.0.0.1:5178/tools/record-audio.html in a browser.
2. The page renders every sound and song offline and the script converts them to 64 kbps mono MP3 with
   Windows' own encoder (`tools/wav-to-mp3.ps1`, nothing to install) into `portal/playgama/audio/`, then exits.
3. `npm run build:playgama` and zip as usual.

## Still open before submitting

1. **Language selector (3.4.4).** The game has no language menu: it follows the platform's language.
   Check whether Playgama requires a selector or only rules on one if it exists.
2. **In the submission form:** set the title to "Scrap Empire Tycoon" (3.5.1), set the orientation to
   landscape so their rotate placeholder shows on phones held upright (1.4.3), and declare the 9 languages
   (en, de, es, fr, it, pl, pt, ru, tr).

Sources: https://wiki.playgama.com/playgama/bridge-sdk/api.md and
https://wiki.playgama.com/playgama/game-requirements.md (technical, advertising and user-experience pages).

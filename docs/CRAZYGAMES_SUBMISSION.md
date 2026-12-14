# CrazyGames submission

How Scrap Empire Tycoon meets the CrazyGames requirements (docs.crazygames.com/requirements, read 2026-12-08), and what to pick in the Developer Portal.

## Build

- `npm run build:cg` builds into `dist-crazygames/`. Zip the folder's contents, with `index.html` at the top level. Don't zip with Windows PowerShell 5.1's Compress-Archive: it writes `assets\file` paths that break on Linux servers. Use 7-Zip (`7z a -tzip -mx=9 ../dist-crazygames-upload.zip ./*` from inside the folder). Don't use Python's zipfile either: it lists files without their folders, and the CrazyGames preview then failed to load anything in `assets/` ("could not load index-….js"), while 7-Zip writes the folder entries too.
- **The build has no folders.** The CrazyGames file host served only the top-level files of the uploaded zip: everything in `assets/` and later in `models/…` came back missing, whatever zip tool made the upload. So the script, stylesheet and fonts sit next to `index.html` (`assetsDir: ''`), and `build/flat-models.mjs` moves each model to the top level as `<kit>-<name>.glb` with its texture as `<kit>-colormap.png` (rewriting the path inside the GLB). The dev server still loads `public/models/` with its folders. If the game can't start, the error screen lists the page address and how the host answers for `favicon.svg`, `models-CREDITS.md` and the script.
- The game ships as one plain deferred script, not an ES module (see `classicScript` in vite.config.ts). The module build stuck on the loading screen in the CrazyGames preview: browsers silently drop module scripts when a host sends the wrong file type or headers, while plain scripts load either way. If the code still can't start, the loading screen says so after 20 s with the browser's reason.
- Size: about 3.2 MB and 58 files (fonts for every language are included; a browser downloads only the ones it needs), with relative paths only. The limits are 50 MB initial download (20 MB for the mobile homepage) and 1,500 files.

## Submission form

- **Game name:** Scrap Empire Tycoon. "Scrap Empire" was already taken on CrazyGames (2026-12-14), so the game's title, logos, covers and videos all carry TYCOON. The save keys still start with `scrap-empire.`, so nothing is lost.
- **Launch:** Basic. **Engine:** HTML5 (Three.js).
- **Progress Save:** "Yes, using the Data Module from the CrazyGames SDK". Without it, the Data module throws `dataModuleDisabled` and the game falls back to the browser's storage, so cloud saves are lost.
- **Orientations (mobile):** landscape only. On CrazyGames the portal asks players to turn their phone, so the game doesn't show its own "turn your phone" screen there (it does elsewhere, with no way to play upright).
- **Controls:**
  - WASD or arrow keys to walk.
  - Q (or the Drop button) to drop what you carry.
  - Esc or P for settings.
  - On touch screens, drag on the left of the screen to walk, and use the Drop button to drop what you carry. Stand still on a pad to buy, build or sell.
- **Description:**

  > Turn a dusty junkyard into a booming recycling empire! In Scrap Empire Tycoon you collect scrap at the dump, feed it into the shredder and sell the metal for cash. Upgrade how much you carry and grab a magnet to pull scrap toward you. Hire workers to keep the yard running, build factory lines that turn metal into products, and serve the supplier and buyer trucks that roll in. Rare metals like gold and platinum turn up as your yard grows. Dress up your character, level up, and keep earning while you're away. How big can your scrap empire get?

- **Languages:** English, Spanish, Portuguese (Brazil), French, German, Italian, Polish, Russian, Turkish.
- **Multiplayer:** none. **Account login:** none; everyone plays as a guest. **In-game purchases:** none.
- **Assets:**
  - Three covers with only the title as text: 1920×1080, 800×1200 and 800×800.
  - A 15–20 s silent gameplay video in 1080p landscape and 1080p portrait.

## What the game does to comply

- **SDK events:**
  - `loadingStart` and `loadingStop` wrap the loading screen.
  - `gameplayStart` fires as soon as a new player is in the yard, and on PLAY from the menu or CONTINUE from settings.
  - `gameplayStop` fires on the menu and the settings window.
  - None of them is ever sent twice in a row.
- **Getting into play:**
  - New players land straight in gameplay.
  - Returning players get the main menu, one click from play.
- **Progress:**
  - `reportGameCompletedPercentage` reports the business level, from 0% at level 1 to 100% at the top level. It only ever moves forward.
  - `happytime` fires on level-ups only, which happens 9 times in the whole game.
- **Audio:** the portal's `muteAudio` silences everything, whatever the in-game switches say. Audio starts and resumes on taps and key presses (iOS).
- **Devices:**
  - Phone or desktop comes from the SDK's `systemInfo.device.type`, not from touch support.
  - The canvas pixel ratio is capped for low-end devices.
  - The game rules run at a fixed tick, so 144 Hz screens play the same as 60 Hz ones.
- **Language:** picked from the SDK's `systemInfo.locale` (English if there is no translation), with numbers in the local format. `?lang=xx` overrides it for testing.
- **Rewarded video:** the yard pauses and gameplayStop is sent for the whole video; audio mutes only from adStarted. No reward on adError. The Double button exists only while ads are on, so Basic Launch (ads disabled) never shows a dead button.
- **happytime:** only at the biggest milestones (business levels 3, 5, 7 and 10), as the SDK asks it to be used sparingly.
- **Layout:** text is legible at 821×462, the smallest desktop window. No fullscreen button (the portal provides one), no external links, and no other portals' branding.
- **Ads:**
  - None during the Basic Launch (`ADS_LIVE = false` in `src/platform/crazygames.ts`).
  - At Full Launch there is one rewarded video, which doubles the welcome-back earnings. It sits next to a Collect button of the same size and colour, rewards only on `adFinished`, and is left out under an ad blocker.
  - No midgame ads.

## At Full Launch

1. Set `ADS_LIVE = true` in `src/platform/crazygames.ts`, rebuild and upload.

## Store assets (`store-assets/crazygames/`)

- `cover-landscape-1920x1080.png`, `cover-portrait-800x1200.png` and `cover-square-800x800.png` are rendered from the game, with the title as the only text. The TYCOON badge was added afterwards with Pillow, in the same style as the in-game logo.
- `video-landscape-1920x1080.mp4` (35 MB) and `video-portrait-1080x1620.mp4` (31 MB, 2:3) are 18.0 s, silent, 30 fps H.264, recorded from the game at real speed with no HUD. Each opens on its cover (0.5 s; swapped for the TYCOON covers without re-encoding the rest), then cuts between shots: collecting scrap at the dump, a close-up of the shredders, unloading metal into the bins, the factory's robot arms, trucks loading and driving off, a close-up of the character changing outfits, and a pull-back over the busy yard. No text, cursor, black frames or speed-up. They aren't committed, because of their size.

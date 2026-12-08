# CrazyGames submission

How Scrap Empire meets the CrazyGames requirements (docs.crazygames.com/requirements, read 2026-12-08), and what to pick in the Developer Portal.

## Build

- `npm run build:cg` builds into `dist-crazygames/`. Zip the folder's contents, with `index.html` at the top level.
- Size: about 2.9 MB and 42 files, with relative paths only. The limits are 50 MB initial download (20 MB for the mobile homepage) and 1,500 files.

## Submission form

- **Progress Save:** "Yes, using the Data Module from the CrazyGames SDK". Without it, the Data module throws `dataModuleDisabled` and the game falls back to the browser's storage, so cloud saves are lost.
- **Orientations (mobile):** landscape and portrait. The game plays in both. On CrazyGames it doesn't show its own "turn your phone" screen, since the portal handles orientation.
- **Controls:**
  - WASD or arrow keys to walk.
  - Q (or the Drop button) to drop what you carry.
  - Esc or P for settings.
  - On touch screens, drag on the left of the screen to walk, and use the Drop button to drop what you carry. Stand still on a pad to buy, build or sell.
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
- **Layout:** text is legible at 821×462, the smallest desktop window. No fullscreen button (the portal provides one), no external links, and no other portals' branding.
- **Ads:**
  - None during the Basic Launch (`ADS_LIVE = false` in `src/platform/crazygames.ts`).
  - At Full Launch there is one rewarded video, which doubles the welcome-back earnings. It sits next to a Collect button of the same size and colour, rewards only on `adFinished`, and is left out under an ad blocker.
  - No midgame ads.

## At Full Launch

1. Set `ADS_LIVE = true` in `src/platform/crazygames.ts`, rebuild and upload.

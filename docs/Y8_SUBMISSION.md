# Y8 submission

Written 2026-12-27 from Y8's own pages, read that day. The CrazyGames and Playgama builds are separate and unchanged.

## The 31 December date

[Y8's terms](https://developer.y8.com/terms), section 10, last updated 17 December 2026:

- **Game created in the Developer Portal on or before 31 December 2026:** the older terms stay. You can ask for
  removal at any time, and Y8 removes the game within 10 business days of verifying the request.
- **Created on or after 1 January 2027:** it must stay up for 12 months from its first public release, and players
  get two calendar months' notice before removal.

What counts is the creation date in Y8's portal record, not the upload or the release. Y8 gives no time zone, so
don't leave it to the last day.

## What you do on Y8

By 31 December:

1. Create a developer account at https://developer.y8.com/ (18 or older) and read and accept the terms yourself.
2. Create a studio: a name of 4–32 characters (permanent once published) and a 175×175 logo. Y8 approves studios.
   Pick one of the three logos in `store-assets/y8/studio-logo/` (see "Studio name and logo" below).
   If the portal won't let you create a game until then, this wait is the risk, so start early.
3. My Games → create the game. It asks only for the name: **Scrap Empire Tycoon**. This is the step the date applies to.

Afterwards, in any order you like:

4. Open the game's **SDK Initialization** tab and copy the **App ID** and **Game ID**. If the App ID says "Not yet
   available", reload.
5. Put both in `src/platform/y8-ids.ts` (or send them to Claude), then rebuild and zip (below). **The current zip has
   no IDs: it plays, but Y8 needs the final one, with the IDs.**
6. Upload the zip on the **Builds** tab, fill in the texts, images and video below, and test the draft on Y8.
7. Request Review. After a rejection the wait before resubmitting grows: 0, 6, 12, 24 hours, then 2 and 5 days.

Revenue is 50% of ad revenue. Minimum payout: $100 by PayPal, $500 by wire.

## Studio name and logo

The studio is for all your games, so neither mentions Scrap Empire. Upload one file from `store-assets/y8/studio-logo/`;
all three are 175×175 PNG and far under Y8's 2 MB limit ([studio page](https://docs.y8.com/studio/studio/)).

| Logo | Name ideas that suit it |
|---|---|
| `1-pixel-spark-175x175.png` | Pixel Ember Games, Sparkcrate Games |
| `2-play-critter-175x175.png` | Blinkbeast Games |
| `3-button-block-175x175.png` | Odd Button Games, Tumbleblock Games |

A quick web search on 2026-12-27 found no game studio using these names. That isn't a trademark check, and Y8 itself
decides whether a name is free there. SVG and 1400 px versions are in `source/`; `python tools/studio-logos.py` redraws them.

## Texts

- **Name:** Scrap Empire Tycoon
- **Description:** Turn a dusty junkyard into a booming recycling empire! In Scrap Empire Tycoon you collect scrap at
  the dump, feed it into the shredder and sell the metal for cash. Upgrade how much you carry and grab a magnet to
  pull scrap toward you. Hire workers to keep the yard running, build factory lines that turn metal into products,
  and serve the supplier and buyer trucks that roll in. Rare metals like gold and platinum turn up as your yard
  grows. Dress up your character, level up, and keep earning while you're away. How big can your scrap empire get?
- **Controls:** WASD or arrow keys to walk. Q drops what you carry. Esc or P opens settings. On touch screens, drag on
  the left of the screen to walk and use the Drop button. Stand still on a pad to buy, build or sell.
- **Category / tags:** simulation, tycoon, management, idle, 3D
- **Devices:** desktop, phone and tablet. **Orientation:** landscape. **Players:** 1
- **Languages:** English, German, Spanish, French, Italian, Polish, Portuguese, Russian, Turkish
- **AI declaration:** Y8 requires an honest one. The code was written with Claude, an AI tool. Declare the cover art
  too if an AI tool made it.

Y8's docs don't list the exact form fields, so some of these may not be asked for.

## Images and video

In `store-assets/y8/`, already at Y8's exact sizes:

| Y8's field | File |
|---|---|
| Widescreen Screenshot (1280×720) | `widescreen-1` to `widescreen-4` |
| Standard Screenshot (760×570) | `standard-1`, `standard-2` |
| Landscape Promo (1920×1080) | `landscape-promo-1920x1080.jpg` |
| Portrait Promo (1080×1920) | `portrait-promo-1080x1920.jpg` (enlarged from the 800×1200 cover, so slightly soft) |
| Game Card Promo (760×570) | `game-card-760x570.jpg` |

A video is required before review: `store-assets/crazygames/Videos/video-landscape-1920x1080.mp4` (18 s, 35 MB) is
within the limits (at least 15 s, at most 50 MB). It opens on the old cover for half a second, and Y8 asks for
gameplay without logos or long intros, so that opening may need trimming.

## Build

1. `npm run build:y8` writes `dist-y8/`.
2. `cd dist-y8 && "/c/Program Files/7-Zip/7z.exe" a -tzip -mx=9 ../dist-y8-upload.zip ./*` (delete the old zip first).

To test it locally, use the launch config "y8-build" (port 5179).

It calls Y8's own SDK (`src/platform/y8.ts`), not Playgama's Bridge. Bridge sends events to playgama.com, and it
rewrites the whole save on every write, while Y8's cloud storage takes one write per key every 5 seconds and 30 KB.

| Y8's rule | How |
|---|---|
| Pause and mute when hidden or out of focus | The yard freezes and goes silent, and resumes on return |
| Only Y8's ads, after a button press | One at PLAY and one at CONTINUE; Y8 limits them to about one per 3 minutes |
| Rewarded video optional | Only the "double it" offer; pays only if watched to the end |
| Playable as a guest, progress kept | Saved in the browser. No Y8 login or cloud saves, so progress doesn't follow a player to another device |
| No external links or debug menus | None; `?debug` does nothing in this build |

## Can only be tested on Y8

- The real App ID and Game ID, and whether Y8 sees its SDK as working.
- Real ads: they've only been tested with a stand-in for Y8's SDK.
- Whether Y8 accepts the zip. Its docs don't give a format or size limit; ours has `index.html` at the top and no folders.
- Saves inside Y8's page.

Sources: [terms](https://developer.y8.com/terms), [developer FAQ](https://developer.y8.com/),
[game requirements](https://docs.y8.com/studio/game-requirements/), [media](https://docs.y8.com/studio/media/),
[creating a game](https://docs.y8.com/studio/create-game/), [studio](https://docs.y8.com/studio/studio/),
[SDK](https://docs.y8.com/sdk/intro/), [ads](https://docs.y8.com/sdk/advertising/),
[cloud storage](https://docs.y8.com/sdk/cloud-storage/).

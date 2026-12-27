// Every subset, each with its unicode-range: a browser downloads only the ones on screen (latin-ext for ğ, ł…).
import '@fontsource/lilita-one/400.css';
import '@fontsource/nunito/800.css';
import '@fontsource/nunito/900.css';
import './ui/styles.css';
import { Vector2 } from 'three';
import type { GameContext } from './context';
import { STATIONS, TRUCK_ROUTE, YARD } from './data/layout';
import { DebugOverlay } from './debug/overlay';
import { money, setLocale, t } from './i18n';
import { InputManager } from './input';
import { createPlatform } from './platform';
import { AutoSaver } from './save/autosave';
import { SAVE_KEYS, SaveManager } from './save/saveManager';
import { parseGrid } from './sim/grid';
import { Simulation } from './sim/simulation';
import { createNewGame, isGameState, sanitizeState } from './sim/state';
import { Music, MUSIC_FILES } from './audio/music';
import { AUDIO_FILES, Recordings } from './audio/files';
import { SOUND_IDS, Sfx, soundFile } from './audio/sfx';
import { SETTINGS_KEY, SettingsStore } from './settings';
import { isEscape, setEscapeKey } from './keys';
import { Hud } from './ui/hud';
import { PauseMenu } from './ui/pause';
import { Menu, type MenuInfo } from './ui/menu';
import { BUSINESS_LEVELS, businessLevel, gameProgress } from './data/balance';
import type { GameState } from './sim/state';
import type { Settings } from './settings';
import { Toasts } from './ui/toasts';
import { loadModels } from './view/assets';
import { World } from './view/world';
import { RotateHint } from './ui/rotate';
import { ProfileEditor } from './ui/profile';
import { isTouchDevice, setTouchDevice } from './device';
import { MenuScene } from './view/menuScene';

// Tells index.html's watchdog the code arrived and ran: from here on, boot() reports its own failures.
(window as unknown as { __scrapStarted?: boolean }).__scrapStarted = true;

// The loading screen lives in index.html, so it shows before this code arrives; this drives its bar.
const loader = document.getElementById('loader');
const loaderFill = loader?.querySelector<HTMLElement>('.fill');
const loaderStatus = loader?.querySelector<HTMLElement>('.status');

/** Moves the loading bar to `pct` (0..100), with a status line under it. */
/** The portal, once it's up, hears of loading progress too. */
let reportLoading: ((pct: number) => void) | undefined;

function loading(pct: number, text: string): void {
  reportLoading?.(pct);
  if (loaderFill) loaderFill.style.width = `${Math.max(5, Math.min(100, pct))}%`;
  loader?.setAttribute('aria-valuenow', String(Math.round(pct)));
  if (loaderStatus) loaderStatus.textContent = text;
}

/** Fades the loading screen out and removes it. */
function loaderDone(): void {
  if (!loader) return;
  clearInterval((window as unknown as { __loaderTips?: number }).__loaderTips);
  loader.classList.add('done');
  setTimeout(() => loader.remove(), 600);
}

async function boot(): Promise<void> {
  const gameEl = requireElement('game');
  const uiEl = requireElement('ui');
  // The language: ?lang=es for testing, else the portal's locale once its SDK is up (the browser's until then).
  const langParam = new URLSearchParams(location.search).get('lang');
  setLocale(langParam ?? navigator.language ?? 'en');
  loading(8, t('loading.start'));

  const platform = await createPlatform([...Object.values(SAVE_KEYS), SETTINGS_KEY]);
  if (platform.loadingProgress) reportLoading = (pct) => platform.loadingProgress!(pct);
  setEscapeKey(platform.escapeKey !== false);
  setLocale(langParam ?? platform.locale);
  setTouchDevice(platform.device ? platform.device !== 'desktop' : isTouchDevice());
  // The portals handle orientation themselves (the orientation chosen at submission); elsewhere (Y8 too) phones held
  // upright are asked to turn.
  if (platform.name === 'local' || platform.name === 'y8') new RotateHint();
  platform.loadingStart();

  const grid = parseGrid(YARD, STATIONS);
  const saves = new SaveManager(platform.storage, isGameState);
  const loaded = saves.load();
  if (loaded?.fromBackup) console.warn('Main save was unreadable; restored the backup');
  const state = loaded ? sanitizeState(loaded.state, grid, STATIONS) : createNewGame(grid, STATIONS);

  const sim = new Simulation(state, grid, STATIONS, TRUCK_ROUTE.dump);
  platform.progress(gameProgress(businessLevel(state.earned)));
  const autosave = new AutoSaver(saves, sim);
  autosave.start();

  // Q drops everything carried, like the on-screen Drop button.
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyQ' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) sim.requestDrop();
  });

  // Clicking the game focuses its iframe, so the keyboard works on the portal page.
  gameEl.addEventListener('pointerdown', () => window.focus());
  const input = new InputManager(window, gameEl, uiEl);

  const settings = new SettingsStore(platform.storage);
  // The Playgama build plays recordings of the sounds and songs; elsewhere they're synthesised.
  const recordings = AUDIO_FILES ? new Recordings([...SOUND_IDS.map(soundFile), ...Object.values(MUSIC_FILES)]) : undefined;
  const sfx = new Sfx(
    () => !settings.value.sound || platform.audioMuted(),
    recordings && ((id) => recordings.get(sfx.context, soundFile(id))),
  );
  const music = new Music(
    () => sfx.context,
    () => !settings.value.music || platform.audioMuted(),
    recordings && ((track) => recordings.get(sfx.context, MUSIC_FILES[track])),
  );
  // The settings window is created once the world exists; the HUD's gear reaches it through this.
  let openSettings = (): void => {};
  let openProfile = (): void => {};
  const hud = new Hud(uiEl, settings, () => sim.requestDrop(), () => openSettings(), () => openProfile());
  const ctx: GameContext = { platform, sim, input, settings, sfx, hud, toasts: new Toasts(uiEl) };

  loading(15, t('loading.models'));
  const models = await loadModels((done) => loading(15 + done * 75, t('loading.models')));
  loading(95, t('loading.yard'));
  const world = new World(gameEl, ctx, models, uiEl);
  loading(100, t('loading.ready'));
  world.player.setLook(settings.value.look);
  world.setStatueLook(settings.value.look);
  loaderDone();
  uiEl.classList.remove('loading');
  platform.loadingStop();
  world.start();


  // Mouse wheel and touch scrolling never scroll the page around the game.
  window.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });

  // Offline progress: the employees' earnings for the time since the last save, and again whenever the
  // tab comes back after being hidden (the simulation itself pauses while hidden).
  const welcome = (away: number) => {
    const result = sim.applyOffline(away);
    if (result) {
      // A rewarded video interrupts play: the yard stands still and gameplay stops for it, then both resume.
      const double = platform.rewardedAds
        ? async () => {
            const wasPaused = world.paused;
            world.paused = true;
            platform.gameplayStop();
            try {
              return await platform.rewardedBreak();
            } finally {
              world.paused = wasPaused;
              if (!wasPaused) platform.gameplayStart();
            }
          }
        : undefined;
      world.showOffline(result, double);
      autosave.saveNow();
    }
  };

  /** A settings switch (main menu or settings window): flips it, keeps the HUD in step, returns the new state. */
  const flip = (key: 'sound' | 'music' | 'hints'): boolean => {
    settings.set({ [key]: !settings.value[key] });
    hud.refreshButtons();
    return settings.value[key];
  };

  /** A full-screen ad where the portal wants them (Playgama, Y8), with the yard frozen and silent for it. */
  const adBreak = async (): Promise<void> => {
    if (!platform.interstitialBreak) return;
    world.paused = true;
    await platform.interstitialBreak().catch(() => {});
  };

  // The main menu: returning players see it first (one click to play), with the welcome-back summary
  // after PLAY; the settings window's MAIN MENU brings it back. Gameplay starts, for the portal, on PLAY
  // (or at once for a new player, who starts in the yard). No ads here: CrazyGames doesn't allow them on
  // menu or settings buttons.
  let menu: Menu | null = null;
  /** The menu's stage while the menu is up (Customize dresses its character too). */
  let menuStage: MenuScene | null = null;
  let awayMs = loaded ? Date.now() - loaded.savedAt : 0;
  const openMenu = (back: boolean): void => {
    // The yard runs on behind the menu (the player just doesn't move).
    world.menu = true;
    world.paused = false;
    music.setSong('menu');
    // The menu's own stage, drawn instead of the yard until PLAY.
    const stage = new MenuScene(models, settings.value.look);
    menuStage = stage;
    world.menuStage = stage;
    const opened: Menu = new Menu(uiEl, menuInfo(state, settings.value), {
      customize: () => profile.show(),
      play: async () => {
        menu = null;
        world.menuStage = null;
        stage.dispose();
        menuStage = null;
        music.setSong('game');
        world.menu = false;
        await adBreak();
        world.paused = false;
        platform.gameplayStart();
        if (!back) welcome(awayMs);
      },
      sound: () => flip('sound'),
      music: () => flip('music'),
      hints: () => flip('hints'),
    });
    menu = opened;
    world.menuRoom = () => opened.stageRoom(window.innerWidth, window.innerHeight);
  };

  // Customize: saving dresses the player, the menu's stage and the HUD's head, and names the yard.
  const profile = new ProfileEditor(
    uiEl,
    models,
    () => ({ look: settings.value.look, name: settings.value.name }),
    (look, name) => {
      settings.set({ look, name });
      world.player.setLook(look);
      world.setStatueLook(look);
      menuStage?.setLook(look);
      hud.setAvatar(look);
      menu?.setName(name);
    },
    () => sim.state.contractsDone,
  );

  // The settings window (the HUD's gear, Esc or P), with the game frozen behind it.
  const settingsWindow = new PauseMenu(
    uiEl,
    {
      resume: () => resume(),
      menu: () => openMenu(true),
      customize: () => profile.show(() => settingsWindow.reopen()),
      sound: () => flip('sound'),
      music: () => flip('music'),
    },
    () => settings.value,
  );
  const pause = (): void => {
    if (world.paused || world.menu) return;
    world.paused = true;
    settingsWindow.show();
    platform.gameplayStop();
  };
  const resume = async (): Promise<void> => {
    if (!world.paused) return;
    await adBreak();
    world.paused = false;
    platform.gameplayStart();
  };
  openSettings = pause;
  // From the HUD: the game is frozen while Customize is open, and carries on when it closes.
  openProfile = (): void => {
    if (world.paused || world.menu || profile.open) return;
    world.paused = true;
    platform.gameplayStop();
    profile.show(() => {
      world.paused = false;
      platform.gameplayStart();
    });
  };
  window.addEventListener('keydown', (e) => {
    if ((isEscape(e) || e.code === 'KeyP') && !e.repeat && !settingsWindow.open) pause();
  });
  // The portal pausing the game (Playgama, Y8): the yard stands still and stays silent until it resumes.
  let portalPaused = false;
  platform.onPauseChange?.((paused) => {
    if (paused && !world.paused) {
      portalPaused = true;
      world.paused = true;
    } else if (!paused && portalPaused) {
      portalPaused = false;
      world.paused = false;
    }
  });

  if (loaded && state.earned > 0) openMenu(false);
  else {
    // New players land straight in the yard, which is playable at once (a CrazyGames rule).
    platform.gameplayStart();
    welcome(awayMs);
  }

  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenAt = Date.now();
    else if (hiddenAt) {
      // Time away while the first menu is still up is added to what it shows after PLAY.
      if (menu?.open) awayMs += Date.now() - hiddenAt;
      else welcome(Date.now() - hiddenAt);
    }
  });

  const fps = fpsCounter();
  new DebugOverlay(uiEl, ctx, {
    viewLines: () => {
      const { calls, triangles } = world.renderer.info.render;
      const size = world.renderer.getDrawingBufferSize(new Vector2());
      return [`fps     ${fps()}`, `draws   ${calls}  tris ${Math.round(triangles / 1000)}k`, `canvas  ${size.x}×${size.y}`];
    },
    resetSave: () => {
      autosave.stop();
      for (const key of Object.values(SAVE_KEYS)) platform.storage.removeItem(key);
      location.reload();
    },
  });

  if (import.meta.env.DEV) Object.assign(window, { scrap: { ...ctx, saves, autosave, world, settings, profile, music } });
}

/** What the main menu's nameplate shows: level, earnings, staff income and progress to the next level. */
function menuInfo(state: GameState, settings: Readonly<Settings>): MenuInfo {
  const level = businessLevel(state.earned);
  const from = BUSINESS_LEVELS[level - 1] ?? 0;
  const to = BUSINESS_LEVELS[level];
  const progress = to === undefined ? 1 : (state.earned - from) / (to - from);
  return {
    level,
    earned: t('menu.earnedAmount', { amount: money(Math.floor(state.earned)) }),
    income: state.employees.length > 0 && state.autoRate >= 0.1 ? t('menu.perSecond', { amount: `$${state.autoRate.toFixed(1)}` }) : '',
    progress,
    progressText: to === undefined ? t('menu.maxLevel') : t('menu.toLevel', { level: level + 1, pct: Math.floor(progress * 100) }),
    sound: settings.sound,
    music: settings.music,
    hints: settings.hints,
    name: settings.name,
  };
}

/** Frames per second, counted over the last second. */
function fpsCounter(): () => number {
  let frames = 0;
  let fps = 0;
  let since = performance.now();
  const tick = () => {
    frames++;
    const now = performance.now();
    if (now - since >= 1000) {
      fps = Math.round((frames * 1000) / (now - since));
      frames = 0;
      since = now;
    }
    requestAnimationFrame(tick);
  };
  tick();
  return () => fps;
}

function requireElement(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el;
}

boot().catch((err: unknown) => {
  console.error(err);
  // The loading screen stays, with its Try again button.
  clearInterval((window as unknown as { __loaderTips?: number }).__loaderTips);
  loader?.classList.add('failed');
  if (loaderStatus) loaderStatus.textContent = t('boot.error');
});

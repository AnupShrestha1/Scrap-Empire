// Scrap Empire is a landscape game. A phone held upright gets a "turn your phone" screen until it's turned;
// where the browser allows it (a fullscreen page) the screen is also locked to landscape. On CrazyGames the
// portal does this itself (the game is submitted as landscape-only), so main.ts only shows this elsewhere.
// The game itself never asks for fullscreen: the portals handle that.
import { t } from '../i18n';

/** A touch device: rotating only makes sense where the screen turns. */
function isPhone(): boolean {
  return window.matchMedia?.('(pointer: coarse)').matches ?? false;
}

function isPortrait(): boolean {
  return window.innerHeight > window.innerWidth;
}

/** Asks the browser to keep the screen sideways; most only allow it in fullscreen, so failure is expected. */
function lockLandscape(): void {
  const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
  orientation?.lock?.('landscape').catch(() => {});
}

export class RotateHint {
  private readonly root: HTMLDivElement;

  constructor() {
    this.root = document.createElement('div');
    this.root.className = 'rotate';
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', t('rotate.title'));
    this.root.innerHTML = `
      <div class="rotate-phone" aria-hidden="true"><i></i></div>
      <p class="rotate-title"></p>
      <p class="rotate-sub"></p>`;
    this.root.querySelector('.rotate-title')!.textContent = t('rotate.title');
    this.root.querySelector('.rotate-sub')!.textContent = t('rotate.body');
    document.body.append(this.root);

    const update = () => this.update();
    window.addEventListener('resize', update);
    screen.orientation?.addEventListener?.('change', update);
    // Try the lock on the first touch (and whenever the page goes fullscreen, when it can succeed).
    window.addEventListener('pointerdown', lockLandscape, { once: true, capture: true });
    document.addEventListener('fullscreenchange', () => document.fullscreenElement && lockLandscape());
    this.update();
  }

  private update(): void {
    this.root.hidden = !isPhone() || !isPortrait();
  }
}

// Landscape by default on phones. The game plays in either orientation, but the yard reads best sideways, so
// a phone held upright gets a "turn your phone" screen with a small way to carry on upright anyway. Where the
// browser allows it (a fullscreen page, as the portals' mobile players often are) the screen is also locked
// to landscape. The game itself never asks for fullscreen: the portals handle that.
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
  /** The player chose to play upright: don't ask again this visit. */
  private dismissed = false;

  constructor() {
    this.root = document.createElement('div');
    this.root.className = 'rotate';
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', t('rotate.title'));
    this.root.innerHTML = `
      <div class="rotate-phone" aria-hidden="true"><i></i></div>
      <p class="rotate-title"></p>
      <p class="rotate-sub"></p>
      <button type="button" class="rotate-skip"></button>`;
    this.root.querySelector('.rotate-title')!.textContent = t('rotate.title');
    this.root.querySelector('.rotate-sub')!.textContent = t('rotate.body');
    const skip = this.root.querySelector<HTMLButtonElement>('.rotate-skip')!;
    skip.textContent = t('rotate.skip');
    skip.addEventListener('click', () => {
      this.dismissed = true;
      this.update();
    });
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
    this.root.hidden = this.dismissed || !isPhone() || !isPortrait();
  }
}

import { t } from '../i18n';
import type { SettingsStore } from '../settings';
import { isTouchDevice } from '../device';

/** How far (in tiles) the player walks before the hint has done its job. */
const WALKED = 2;

/**
 * The first seconds of a first game: how to move. On a keyboard, WASD and arrow keycaps under the player;
 * on a phone, a hand dragging on the left, where the joystick works. It goes once the player has walked a
 * couple of tiles, and never shows again (settings.moved); returning players never see it.
 */
export class MoveHint {
  private readonly el: HTMLDivElement;
  private done: boolean;
  private start: { x: number; y: number } | null = null;

  constructor(layer: HTMLElement, private readonly settings: SettingsStore, returning: boolean) {
    this.done = settings.value.moved || returning;
    this.el = document.createElement('div');
    this.el.hidden = true;
    if (this.done) return;
    const touch = isTouchDevice();
    this.el.className = `move-hint ${touch ? 'move-hint-touch' : 'move-hint-keys'}`;
    this.el.setAttribute('role', 'status');
    if (touch) {
      this.el.innerHTML = '<div class="move-hint-track"><div class="move-hint-hand"></div></div>';
    } else {
      const key = (k: string) => `<span class="keycap">${k}</span>`;
      this.el.innerHTML =
        `<div class="keycaps"><div>${key('W')}</div><div>${key('A')}${key('S')}${key('D')}</div></div>` +
        `<span class="move-hint-or">${t('moveHint.or')}</span>` +
        `<div class="keycaps"><div>${key('↑')}</div><div>${key('←')}${key('↓')}${key('→')}</div></div>`;
    }
    const label = document.createElement('div');
    label.className = 'move-hint-label';
    label.textContent = t(touch ? 'moveHint.touch' : 'moveHint.keys');
    this.el.append(label);
    layer.append(this.el);
  }

  /** Each frame: `feet` is the player's feet on screen (keyboard hint sits under them); `blocked` while a menu is up. */
  update(player: { x: number; y: number }, feet: { x: number; y: number }, blocked: boolean): void {
    if (this.done) return;
    if (blocked) {
      this.el.hidden = true;
      return;
    }
    this.start ??= { x: player.x, y: player.y };
    if (Math.hypot(player.x - this.start.x, player.y - this.start.y) >= WALKED) {
      this.done = true;
      this.settings.set({ moved: true });
      this.el.classList.add('out');
      setTimeout(() => this.el.remove(), 400);
      return;
    }
    this.el.hidden = false;
    if (!this.el.classList.contains('move-hint-touch')) {
      this.el.style.transform = `translate(${Math.round(feet.x)}px, ${Math.round(feet.y + 18)}px) translateX(-50%)`;
    }
  }
}

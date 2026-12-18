// The landing menu for returning players, laid out like Cannon Catch Brainrot's: the logo big and tilted top
// left; a nameplate (business level, earnings, progress to the next level), one hero PLAY button and a
// Customize tile bottom left; a settings gear top right (sound, music, hints). Behind it, its own stage
// (MenuScene). Customize opens the Customize editor (src/ui/profile.ts) over it. One click (or Space / Enter) on PLAY and you're in; new players skip the menu
// and land straight in the tutorial.

import { SOUND_ICON, type SoundSwitch } from './sound-icons';
import { isEscape } from '../keys';
import { t } from '../i18n';

export interface MenuInfo {
  level: number;
  /** Lifetime earnings and staff income, already formatted. */
  earned: string;
  income: string;
  /** 0..1 towards the next business level (1 at the top level), and its caption. */
  progress: number;
  progressText: string;
  sound: boolean;
  music: boolean;
  hints: boolean;
  /** The player's name ('' for none). */
  name: string;
}

export interface MenuActions {
  play(): void;
  /** Opens Customize. */
  customize(): void;
  /** Toggle and return the new state (true = on). */
  sound(): boolean;
  music(): boolean;
  hints(): boolean;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

/** Inline icons, drawn in the game's style: a coloured fill with an ink outline. */
const ICON = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4.8v14.4c0 .8.9 1.3 1.6.8l10.6-7.2a1 1 0 0 0 0-1.6L9.6 4c-.7-.5-1.6 0-1.6.8z"/></svg>',
  shirt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 3.5 3 6.5l2 4.2 2.3-1V20.5h9.4V9.7l2.3 1 2-4.2-5.5-3c-.6 1.7-1.9 2.6-3.5 2.6S9.1 5.2 8.5 3.5z"/></svg>',
  // A rising chart: lifetime earnings, unlike the HUD's coin (cash in hand).
  earned: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20.5h18v-3H3z"/><path class="line" d="M4.5 14l5-5 3.5 3.5 6.5-6.5M15 6h4.5v4.5"/></svg>',
  staff: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.8-4 3.8-6 7.5-6s6.7 2 7.5 6z"/></svg>',
  gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.97 4.68 L10.05 1.99 L13.95 1.99 L14.03 4.68 L15.74 5.39 L17.70 3.54 L20.46 6.30 L18.61 8.26 L19.32 9.97 L22.01 10.05 L22.01 13.95 L19.32 14.03 L18.61 15.74 L20.46 17.70 L17.70 20.46 L15.74 18.61 L14.03 19.32 L13.95 22.01 L10.05 22.01 L9.97 19.32 L8.26 18.61 L6.30 20.46 L3.54 17.70 L5.39 15.74 L4.68 14.03 L1.99 13.95 L1.99 10.05 L4.68 9.97 L5.39 8.26 L3.54 6.30 L6.30 3.54 L8.26 5.39Z"/><circle cx="12" cy="12" r="3.4"/></svg>',
  hint: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3z"/><path class="line" d="M9.5 19h5M10.5 21.5h3"/></svg>',
};

export class Menu {
  private readonly root = el('div');
  private closed = false;
  private dock!: HTMLDivElement;
  private readonly plateName: HTMLDivElement;
  private settingsOpen = false;
  private readonly gear: HTMLButtonElement;
  private readonly panel: HTMLDivElement;

  constructor(layer: HTMLElement, info: MenuInfo, private readonly actions: MenuActions) {
    this.root.id = 'menu';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Scrap Empire Tycoon');

    // The logo: SCRAP on top, EMPIRE huge under it (each layer drawn by CSS from data-text), then a TYCOON tag.
    const logo = el('h1', 'mlogo');
    logo.setAttribute('aria-label', 'Scrap Empire Tycoon');
    logo.lang = 'en'; // A name, uppercased by CSS: Turkish rules would turn its i into a dotted İ.
    const top = el('span', 'mlogo-top', 'Scrap');
    top.dataset.text = 'Scrap';
    const main = el('span', 'mlogo-main', 'Empire');
    main.dataset.text = 'Empire';
    // TYCOON: a dark pill under EMPIRE's right end, as on the loading screen and the covers.
    const tag = el('span', 'mlogo-tag', 'Tycoon');
    logo.append(top, main, tag);

    // The nameplate: the business level badge, two stats and the bar to the next level.
    const plate = el('div', 'mplate');
    const badge = el('div', 'mplate-badge');
    badge.append(el('small', '', t('menu.level')), el('b', '', String(info.level)));
    const body = el('div', 'mplate-body');
    const name = el('div', 'mplate-name');
    this.plateName = name;
    this.setName(info.name);
    const stats = el('div', 'mplate-stats');
    const stat = (icon: string, text: string, label: string) => {
      const s = el('span', 'mstat');
      s.title = label;
      s.innerHTML = icon;
      s.append(el('span', '', text));
      stats.append(s);
    };
    stat(ICON.earned, info.earned, t('menu.earned'));
    if (info.income) stat(ICON.staff, info.income, t('menu.income'));
    const bar = el('div', 'mplate-bar');
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', info.progressText);
    const fill = el('i');
    fill.style.width = `${Math.max(3, Math.round(info.progress * 100))}%`;
    bar.append(fill, el('span', '', info.progressText));
    body.append(name, stats, bar);
    plate.append(badge, body);

    // PLAY, the one hero button.
    const play = el('button', 'mplay');
    play.type = 'button';
    const playIcon = el('span', 'mplay-ic');
    playIcon.innerHTML = ICON.play;
    const playText = el('span', 'mplay-tx');
    playText.append(el('span', 'mplay-lb', t('menu.play')), el('span', 'mplay-key', t('menu.playKey')));
    play.append(playIcon, playText);
    play.addEventListener('click', () => this.play());

    // Customize: a tile under PLAY; its card takes the dock's place while open.
    const tile = el('button', 'mtile');
    tile.type = 'button';
    const tileIcon = el('span', 'mtile-ic');
    tileIcon.innerHTML = ICON.shirt;
    tile.append(tileIcon, el('span', 'mtile-lb', t('menu.customize')));
    tile.addEventListener('click', () => this.actions.customize());

    // Settings, in the corner: one gear that opens a small panel of switches.
    const corner = el('div', 'mcorner');
    this.gear = el('button', 'mround mgear');
    this.gear.type = 'button';
    this.gear.innerHTML = ICON.gear;
    this.gear.setAttribute('aria-label', t('menu.settings'));
    this.gear.setAttribute('aria-expanded', 'false');
    this.panel = el('div', 'msettings');
    this.panel.hidden = true;
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-label', t('menu.settings'));
    const rows = el('div', 'msettings-rows');
    // Sound and Music show their icon crossed out while off; the hint icon stays as it is.
    const toggle = (label: string, icon: string | SoundSwitch, on: boolean, flip: () => boolean) => {
      const b = el('button', 'mswitch');
      b.type = 'button';
      b.setAttribute('role', 'switch');
      const ic = el('span', 'mswitch-ic');
      ic.innerHTML = icon;
      b.append(ic, el('span', 'mswitch-lb', label), el('span', 'mswitch-knob'));
      const paint = (state: boolean) => {
        if (icon in SOUND_ICON) ic.innerHTML = SOUND_ICON[icon as SoundSwitch][state ? 'on' : 'off'];
        b.setAttribute('aria-checked', String(state));
        b.classList.toggle('off', !state);
      };
      paint(on);
      b.addEventListener('click', () => paint(flip()));
      rows.append(b);
    };
    toggle(t('menu.sound'), 'sound', info.sound, () => this.actions.sound());
    toggle(t('menu.music'), 'music', info.music, () => this.actions.music());
    toggle(t('menu.hints'), ICON.hint, info.hints, () => this.actions.hints());
    this.panel.append(el('h2', 'msettings-title', t('menu.settings')), rows);
    this.gear.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setSettings(!this.settingsOpen);
    });
    corner.append(this.gear, this.panel);

    const head = el('div', 'mhead');
    head.append(logo);
    this.dock = el('div', 'mdock');
    this.dock.append(plate, play, tile);
    this.root.append(head, this.dock, corner);
    // Taps on the menu never reach the joystick underneath.
    this.root.addEventListener('pointerdown', (e) => e.stopPropagation());
    layer.append(this.root);
    document.body.classList.add('menu-open');
    window.addEventListener('keydown', this.onKey, true);
    document.addEventListener('pointerdown', this.onPress, true);
    // Focus PLAY so a keyboard (or a controller mapped to Enter) starts straight away.
    requestAnimationFrame(() => play.focus({ preventScroll: true }));
  }

  get open(): boolean {
    return !this.closed;
  }

  /** The nameplate's title: the player's scrapyard by name, once they've chosen one. */
  setName(name: string): void {
    this.plateName.textContent = !name
      ? t('menu.yard')
      : t(/s$/i.test(name) ? 'menu.yardOfS' : 'menu.yardOf', { name });
  }

  /**
   * The part of the screen the menu leaves free for its stage (CSS pixels): right of the logo and the
   * buttons on a wide screen, between them when they're stacked on a tall one.
   */
  stageRoom(w: number, h: number): { x: number; y: number; w: number; h: number } {
    const head = this.root.querySelector('.mhead')?.getBoundingClientRect();
    const dock = this.dock.getBoundingClientRect();
    if (!head || !dock || this.closed) return { x: 0, y: 0, w, h };
    if (w < h * 0.75) {
      const y = head.bottom + 4;
      return { x: 0, y, w, h: Math.max(80, dock.top - y - 4) };
    }
    const x = dock.right + 12;
    return { x, y: h * 0.06, w: Math.max(80, w - x - 12), h: h * 0.9 };
  }

  /** While the menu is up the game gets no keys; Space or Enter plays, Esc closes the settings panel. */
  private onKey = (e: KeyboardEvent): void => {
    // Customize, opened over the menu, takes the keys while it's up.
    if (this.closed || document.body.classList.contains('profile-open')) return;
    e.stopImmediatePropagation();
    if (this.settingsOpen) {
      if (isEscape(e)) {
        e.preventDefault();
        this.setSettings(false);
      }
      return;
    }
    if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') {
      e.preventDefault();
      if (!e.repeat) this.play();
    }
  };

  /** A press anywhere outside the settings panel (and its gear, which toggles) closes it. */
  private onPress = (e: PointerEvent): void => {
    const target = e.target as Node | null;
    if (target && (this.panel.contains(target) || this.gear.contains(target))) return;
    this.setSettings(false);
  };

  private setSettings(open: boolean): void {
    if (open === this.settingsOpen) return;
    this.settingsOpen = open;
    this.panel.hidden = !open;
    this.gear.classList.toggle('on', open);
    this.gear.setAttribute('aria-expanded', String(open));
  }

  private play(): void {
    if (this.closed) return;
    this.closed = true;
    window.removeEventListener('keydown', this.onKey, true);
    document.removeEventListener('pointerdown', this.onPress, true);
    document.body.classList.remove('menu-open');
    this.root.classList.add('done');
    setTimeout(() => this.root.remove(), 450);
    this.actions.play();
  }
}

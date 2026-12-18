// The settings window, laid out like Cannon Catch Brainrot's: opened by the HUD's gear (or Esc / P), with the game
// frozen behind it. Two big buttons, CONTINUE and MAIN MENU, one under the other; a How to play button that
// unfolds the controls for this device; the sound and music switches; and a small "i" in the corner for the
// About note. Esc, Space, Enter or CONTINUE closes it.

import { isTouchDevice } from '../device';
import { escapeKeyOn, isEscape } from '../keys';
import { SOUND_ICON, type SoundSwitch } from './sound-icons';
import { t, type StringKey } from '../i18n';

export interface PauseActions {
  resume(): void;
  menu(): void;
  /** Opens Customize (the settings window comes back when it closes). */
  customize(): void;
  /** Toggle and return the new state (true = on). */
  sound(): boolean;
  music(): boolean;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

const ICON = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.8v14.4c0 .8.9 1.3 1.6.8l10.6-7.2a1 1 0 0 0 0-1.6L8.6 4c-.7-.5-1.6 0-1.6.8z"/></svg>',
  home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
};

/** The controls, as [what, how] string keys, for a keyboard and for a touch screen. */
const DESKTOP: [StringKey, StringKey][] = [
  ['howto.walk', 'howto.walkKeys'],
  ['howto.collect', 'howto.collectHow'],
  ['howto.pads', 'howto.padsHow'],
  ['howto.drop', 'howto.dropKeys'],
  ['howto.settings', 'howto.settingsKeys'],
];
const TOUCH: [StringKey, StringKey][] = [
  ['howto.walk', 'howto.walkTouch'],
  ['howto.collect', 'howto.collectHow'],
  ['howto.pads', 'howto.padsHow'],
  ['howto.drop', 'howto.dropTouch'],
];

export class PauseMenu {
  private readonly root = el('div');
  private readonly card = el('div', 'pause-card');
  private readonly howto = el('section', 'pause-howto');
  private readonly howtoBtn = el('button', 'pause-howto-btn');
  private readonly bubble = el('div', 'pause-info-bubble');
  private readonly infoBtn = el('button', 'pause-info-btn', 'i');
  private readonly resumeBtn: HTMLButtonElement;
  private readonly toggles: { paint(): void }[] = [];
  private shown = false;
  private howtoOpen = false;

  constructor(
    layer: HTMLElement,
    private readonly actions: PauseActions,
    private readonly state: () => { sound: boolean; music: boolean },
  ) {
    this.root.id = 'pause';
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', t('pause.title'));
    const title = el('h2', 'pause-title', t('pause.title'));

    // The two big buttons, the same size one under the other.
    const bigButton = (cls: string, icon: string, label: string, key?: string) => {
      const b = el('button', `pause-big ${cls}`);
      b.type = 'button';
      const row = el('span', 'pause-big-row');
      row.innerHTML = icon;
      row.append(label);
      b.append(row);
      if (key) b.append(el('span', 'key', key));
      return b;
    };
    this.resumeBtn = bigButton('pause-continue', ICON.play, t('pause.continue'), escapeKeyOn() ? t('pause.continueKey') : 'P');
    this.resumeBtn.addEventListener('click', () => this.close());
    const menu = bigButton('pause-menu', ICON.home, t('pause.menu'));
    menu.addEventListener('click', () => {
      this.hide();
      this.actions.menu();
    });

    // How to play: unfolds the controls for this device in a paper card under it.
    this.howtoBtn.type = 'button';
    this.howtoBtn.textContent = t('pause.howto');
    this.howtoBtn.setAttribute('aria-expanded', 'false');
    this.howto.hidden = true;
    const controls = el('dl', 'pause-controls');
    const touch = isTouchDevice();
    for (const [what, how] of touch ? TOUCH : DESKTOP) controls.append(el('dt', '', t(what)), el('dd', '', how === 'howto.settingsKeys' && !escapeKeyOn() ? 'P' : t(how)));
    this.howto.append(el('p', 'pause-howto-goal', t('howto.goal')), controls);
    this.howtoBtn.addEventListener('click', () => this.setHowto(!this.howtoOpen));

    // Sound and Music: two equal halves.
    const toggles = el('div', 'pause-toggles');
    const toggle = (label: string, icon: SoundSwitch, read: () => boolean, flip: () => boolean) => {
      const b = el('button', 'pause-toggle');
      b.type = 'button';
      const paint = (on = read()) => {
        b.innerHTML = SOUND_ICON[icon][on ? 'on' : 'off'];
        b.append(t(on ? 'pause.on' : 'pause.off', { label }));
        b.classList.toggle('off', !on);
        b.setAttribute('aria-pressed', String(on));
      };
      paint();
      b.addEventListener('click', () => paint(flip()));
      this.toggles.push({ paint: () => paint() });
      toggles.append(b);
    };
    toggle(t('menu.sound'), 'sound', () => this.state().sound, () => this.actions.sound());
    toggle(t('menu.music'), 'music', () => this.state().music, () => this.actions.music());

    // About: a small round "i" in the corner, opening a bubble above it.
    const info = el('div', 'pause-info');
    this.bubble.hidden = true;
    this.bubble.setAttribute('role', 'note');
    this.bubble.append(el('b', '', t('about.title')), el('span', '', t('about.save')), el('small', 'pause-credits', t('about.credits')));
    this.infoBtn.type = 'button';
    this.infoBtn.setAttribute('aria-label', t('about.label'));
    this.infoBtn.setAttribute('aria-expanded', 'false');
    this.infoBtn.addEventListener('click', () => {
      this.bubble.hidden = !this.bubble.hidden;
      this.infoBtn.setAttribute('aria-expanded', String(!this.bubble.hidden));
    });
    info.append(this.bubble, this.infoBtn);

    const customize = el('button', 'pause-howto-btn pause-customize', t('pause.customize'));
    customize.type = 'button';
    customize.addEventListener('click', () => {
      this.hide();
      this.actions.customize();
    });

    this.card.append(title, this.resumeBtn, menu, this.howtoBtn, this.howto, customize, toggles);
    this.root.append(this.card, info);
    // Taps here must not move the joystick underneath.
    this.root.addEventListener('pointerdown', (e) => e.stopPropagation());
    layer.append(this.root);
    window.addEventListener('keydown', this.onKey, true);
  }

  get open(): boolean {
    return this.shown;
  }

  show(): void {
    if (this.shown) return;
    this.shown = true;
    this.setHowto(false);
    this.bubble.hidden = true;
    for (const toggle of this.toggles) toggle.paint();
    this.root.hidden = false;
    document.body.classList.add('pause-open');
    requestAnimationFrame(() => this.resumeBtn.focus({ preventScroll: true }));
  }

  /** Opens it again after Customize, without resuming the game in between. */
  reopen(): void {
    this.show();
  }

  private hide(): void {
    this.shown = false;
    this.root.hidden = true;
    document.body.classList.remove('pause-open');
  }

  private close(): void {
    if (!this.shown) return;
    this.hide();
    this.actions.resume();
  }

  private setHowto(open: boolean): void {
    this.howtoOpen = open;
    this.howto.hidden = !open;
    this.howtoBtn.setAttribute('aria-expanded', String(open));
  }

  /** While it's open the game gets no keys; Esc, P, Space or Enter closes it. */
  private onKey = (e: KeyboardEvent): void => {
    if (!this.shown) return;
    e.stopImmediatePropagation();
    if (isEscape(e) || ['KeyP', 'Space', 'Enter', 'NumpadEnter'].includes(e.code)) {
      e.preventDefault();
      if (!e.repeat) this.close();
    }
  };
}

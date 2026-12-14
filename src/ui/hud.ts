import { cash, money, t, type StringKey } from '../i18n';
import type { SettingsStore } from '../settings';
import type { Look } from '../data/looks';
import { avatarSvg } from './avatar';
import { currentObjective } from '../sim/systems/objectives';
import { BUSINESS_LEVELS, businessLevel } from '../data/balance';
import type { GameState } from '../sim/state';

const ICON_HINT =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3z" fill="currentColor"/><path d="M9.5 19h5M10.5 21.5h3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

const ICON_GEAR =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M9.97 4.68 10.05 1.99h3.9l.08 2.69 1.71.71 1.96-1.85 2.76 2.76-1.85 1.96.71 1.71 2.69.08v3.9l-2.69.08-.71 1.71 1.85 1.96-2.76 2.76-1.96-1.85-1.71.71-.08 2.69h-3.9l-.08-2.69-1.71-.71-1.96 1.85-2.76-2.76 1.85-1.96-.71-1.71-2.69-.08v-3.9l2.69-.08.71-1.71-1.85-1.96 2.76-2.76 1.96 1.85zM12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8z"/></svg>';

const ICON_DROP =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v11M7 10l5 5 5-5" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 18h16v3H4z" fill="currentColor"/></svg>';

/** The always-visible HUD: cash, the current objective, and sound and hint toggles. */
export class Hud {
  private readonly cash: HTMLSpanElement;
  private readonly level: HTMLSpanElement;
  private readonly levelFill: HTMLSpanElement;
  /** What the staff earn per second, under the cash (empty without staff). */
  private readonly income: HTMLSpanElement;
  /** What the next business level opens, under the level bar. */
  private readonly next: HTMLSpanElement;
  private readonly objective: HTMLDivElement;
  private readonly objectiveText: HTMLSpanElement;
  private readonly objectiveCount: HTMLSpanElement;
  private readonly objectiveReward: HTMLSpanElement;
  private readonly hintButton: HTMLButtonElement;
  private readonly profileButton: HTMLButtonElement;
  private readonly dropButton: HTMLButtonElement;
  private shown = '';

  constructor(
    layer: HTMLElement,
    private readonly settings: SettingsStore,
    onDrop: () => void,
    /** Opens the settings window. */
    onSettings: () => void,
    /** Opens Customize. */
    onProfile: () => void,
  ) {
    const bar = el('div', 'hud');
    const chip = el('div', 'hud-chip');
    chip.setAttribute('aria-label', t('hud.cash'));
    const coin = el('span', 'hud-coin');
    coin.textContent = '$';
    this.cash = el('span', 'hud-value');
    chip.append(coin, this.cash);

    const levelChip = el('div', 'hud-chip hud-level');
    this.level = el('span', 'hud-level-text');
    const track = el('span', 'hud-level-track');
    this.levelFill = el('span', 'hud-level-fill');
    track.append(this.levelFill);
    this.next = el('span', 'hud-next');
    levelChip.append(this.level, track, this.next);
    this.income = el('span', 'hud-income');
    // Top left, like Cannon Catch Brainrot's wallet: the cash, the staff's income under it, then the level.
    const wallet = el('div', 'hud-wallet');
    wallet.append(chip, this.income, levelChip);

    this.objective = el('div', 'hud-objective');
    this.objectiveText = el('span', 'hud-objective-text');
    this.objectiveCount = el('span', 'hud-objective-count');
    this.objectiveReward = el('span', 'hud-objective-reward');
    this.objective.append(this.objectiveText, this.objectiveCount, this.objectiveReward);
    bar.append(this.objective);

    const buttons = el('div', 'hud-buttons');
    this.hintButton = iconButton(() => this.toggle('hints'));
    this.hintButton.innerHTML = ICON_HINT;
    const settingsButton = iconButton(onSettings);
    settingsButton.innerHTML = ICON_GEAR;
    settingsButton.setAttribute('aria-label', t('pause.title'));
    this.profileButton = iconButton(onProfile);
    this.profileButton.classList.add('hud-profile');
    this.profileButton.setAttribute('aria-label', t('profile.open'));
    this.profileButton.title = t('profile.open');
    this.setAvatar(settings.value.look);
    buttons.append(this.profileButton, this.hintButton, settingsButton);

    // Drop everything carried, from the left edge where a thumb can reach it (Q on a keyboard).
    this.dropButton = el('button', 'hud-drop');
    this.dropButton.type = 'button';
    this.dropButton.innerHTML = `${ICON_DROP}<span>${t('hud.drop')}</span>`;
    this.dropButton.setAttribute('aria-label', t('hud.dropLabel'));
    this.dropButton.addEventListener('click', onDrop);
    this.dropButton.addEventListener('pointerdown', (e) => e.stopPropagation());
    layer.append(wallet, bar, buttons, this.dropButton);
    this.refreshButtons();
    // Longer words (Russian "Бросить", German) would touch the circle's edge: shrink the label to fit inside it.
    const fitDrop = (): void => fitLabel(this.dropButton);
    void document.fonts?.ready.then(fitDrop);
    window.addEventListener('resize', fitDrop);
  }

  update(state: GameState): void {
    this.dropButton.disabled = state.player.stack.length === 0;
    const objective = currentObjective(state);
    const rate = state.employees.length > 0 && state.autoRate >= 0.1 ? state.autoRate.toFixed(1) : '';
    const key = `${state.money}|${state.earned}|${state.objectives.index}|${state.objectives.progress}|${rate}`;
    if (key === this.shown) return;
    this.shown = key;
    this.cash.textContent = cash(state.money);
    this.income.textContent = rate ? t('hud.income', { rate }) : '';
    const level = businessLevel(state.earned);
    this.level.textContent = t('hud.level', { level });
    const from = BUSINESS_LEVELS[level - 1] ?? 0;
    const to = BUSINESS_LEVELS[level];
    this.levelFill.style.width = to === undefined ? '100%' : `${Math.round(((state.earned - from) / (to - from)) * 100)}%`;
    this.next.textContent = to === undefined ? '' : t('hud.next', { what: t(`next.${level + 1}` as StringKey) });
    this.objective.hidden = !objective;
    if (!objective) return;
    // A level goal says how much more to earn, counting down live, rather than just "Reach level 5".
    const reach = /^reachLevel(\d+)$/.exec(objective.id);
    const goal = reach ? BUSINESS_LEVELS[Number(reach[1]) - 1] : undefined;
    this.objectiveText.textContent =
      reach && goal !== undefined && state.earned < goal
        ? t('objective.earnMore', { amount: money(goal - state.earned), level: Number(reach[1]) })
        : t(`objective.${objective.id}` as StringKey);
    this.objectiveCount.textContent = objective.target > 1 ? `${Math.min(state.objectives.progress, objective.target)}/${objective.target}` : '';
    this.objectiveReward.textContent = `+${money(objective.reward)}`;
  }

  /** Redraws the profile button's head (after Customize saves). */
  setAvatar(look: Look): void {
    this.profileButton.innerHTML = avatarSvg(look);
  }

  private toggle(setting: 'hints'): void {
    this.settings.set({ [setting]: !this.settings.value[setting] });
    this.refreshButtons();
  }

  /** Redraws the toggles (after the main menu's settings change them too). */
  refreshButtons(): void {
    const { hints } = this.settings.value;
    this.hintButton.setAttribute('aria-label', t(hints ? 'hud.hintsOff' : 'hud.hintsOn'));
    this.hintButton.setAttribute('aria-pressed', String(hints));
    this.hintButton.classList.toggle('off', !hints);
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

function iconButton(onClick: () => void): HTMLButtonElement {
  const b = el('button', 'hud-button');
  b.type = 'button';
  b.addEventListener('click', onClick);
  // Don't let a tap on the button also start the joystick underneath.
  b.addEventListener('pointerdown', (e) => e.stopPropagation());
  return b;
}

/** Shrinks a round button's text label until it sits well inside the circle (at most 78% of its width). */
function fitLabel(button: HTMLElement): void {
  const label = button.querySelector('span');
  if (!label) return;
  label.style.fontSize = '';
  const room = button.clientWidth * 0.78;
  const width = label.getBoundingClientRect().width;
  if (room > 0 && width > room) {
    const size = parseFloat(getComputedStyle(label).fontSize);
    label.style.fontSize = `${Math.max(10, Math.floor((size * room) / width))}px`;
  }
}

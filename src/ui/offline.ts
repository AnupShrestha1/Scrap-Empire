import { t } from '../i18n';

const ICON_VIDEO =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="14" height="14" rx="3" fill="currentColor"/><path d="M17 10l5-3v10l-5-3z" fill="currentColor"/></svg>';

/**
 * The welcome-back card where rewarded videos are on offer: what the staff earned while the player was
 * away, a Collect button, and beside it an optional video that doubles it. Following Poki's rules, the
 * plain button is never smaller than the video one, and the video one isn't green and shows a video icon.
 */
export class OfflineCard {
  private readonly el: HTMLDivElement;
  private readonly body: HTMLParagraphElement;
  private readonly amount: HTMLDivElement;
  private readonly collect: HTMLButtonElement;
  private readonly double: HTMLButtonElement;
  private onDouble: (() => Promise<void>) | null = null;

  constructor(layer: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'game-card offline-card';
    this.el.hidden = true;
    const title = document.createElement('h2');
    title.textContent = t('offline.title');
    this.body = document.createElement('p');
    this.amount = document.createElement('div');
    this.amount.className = 'offline-amount';
    const buttons = document.createElement('div');
    buttons.className = 'offline-buttons';
    this.collect = document.createElement('button');
    this.collect.type = 'button';
    this.collect.className = 'btn btn-go';
    this.collect.textContent = t('offline.collect');
    this.collect.addEventListener('click', () => this.hide());
    this.double = document.createElement('button');
    this.double.type = 'button';
    this.double.className = 'btn btn-safety offline-double';
    this.double.innerHTML = `${ICON_VIDEO}<span>${t('offline.double')}</span>`;
    this.double.addEventListener('click', () => void this.watch());
    buttons.append(this.collect, this.double);
    this.el.append(title, this.body, this.amount, buttons);
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    layer.append(this.el);
  }

  /** Shows the card; `onDouble` plays the video and pays the extra, resolving when done. */
  show(body: string, amount: string, onDouble: () => Promise<void>): void {
    this.body.textContent = body;
    this.amount.textContent = amount;
    this.onDouble = onDouble;
    this.collect.disabled = this.double.disabled = false;
    this.el.hidden = false;
  }

  hide(): void {
    this.el.hidden = true;
    this.onDouble = null;
  }

  private async watch(): Promise<void> {
    const onDouble = this.onDouble;
    if (!onDouble) return;
    this.collect.disabled = this.double.disabled = true;
    await onDouble();
    this.hide();
  }
}

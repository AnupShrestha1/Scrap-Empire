import { t } from '../i18n';

/**
 * The pause screen: a dimmed overlay with a big Resume button. Opened by the HUD's pause button, Esc or P;
 * resuming is where a portal may show an ad (see main.ts).
 */
export class PauseMenu {
  private readonly el: HTMLDivElement;

  constructor(layer: HTMLElement, onResume: () => void) {
    this.el = document.createElement('div');
    this.el.className = 'pause-screen';
    this.el.hidden = true;
    const panel = document.createElement('div');
    panel.className = 'pause-panel';
    const title = document.createElement('h2');
    title.textContent = t('pause.title');
    const resume = document.createElement('button');
    resume.type = 'button';
    resume.className = 'btn btn-go pause-resume';
    resume.textContent = t('pause.resume');
    resume.addEventListener('click', onResume);
    panel.append(title, resume);
    this.el.append(panel);
    // Taps here must not move the joystick underneath.
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    layer.append(this.el);
  }

  show(): void {
    this.el.hidden = false;
  }

  hide(): void {
    this.el.hidden = true;
  }
}

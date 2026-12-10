export type ToastKind = 'info' | 'warn' | 'good';

const SHOW_MS = 2600;
const MAX_SHOWN = 2;

interface Toast {
  el: HTMLDivElement;
  text: string;
  timer: ReturnType<typeof setTimeout>;
}

/** Short messages under the HUD. At most two at once; repeating a message refreshes it instead of stacking. */
export class Toasts {
  /** The column of toasts; the level-up banner moves it below itself while it shows. */
  readonly root: HTMLDivElement;
  private readonly shown: Toast[] = [];

  constructor(layer: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'toasts';
    this.root.setAttribute('role', 'status');
    this.root.setAttribute('aria-live', 'polite');
    layer.append(this.root);
  }

  show(text: string, kind: ToastKind = 'info'): void {
    const existing = this.shown.find((t) => t.text === text);
    if (existing) {
      clearTimeout(existing.timer);
      existing.timer = setTimeout(() => this.remove(existing), SHOW_MS);
      return;
    }
    if (this.shown.length >= MAX_SHOWN) this.remove(this.shown[0]!);
    this.placeUnderHud();
    const el = document.createElement('div');
    el.className = `toast toast-${kind}`;
    el.textContent = text;
    this.root.append(el);
    const toast: Toast = { el, text, timer: setTimeout(() => this.remove(toast), SHOW_MS) };
    this.shown.push(toast);
  }

  /** Keeps the toasts clear of the objective bar, which wraps to two lines on narrow screens. */
  private placeUnderHud(): void {
    const layer = this.root.parentElement;
    const hud = layer?.querySelector<HTMLElement>('.hud');
    if (!layer || !hud || hud.offsetParent === null) return;
    const bottom = hud.getBoundingClientRect().bottom - layer.getBoundingClientRect().top;
    this.root.style.setProperty('--toast-top', `${Math.round(bottom + 6)}px`);
  }

  private remove(toast: Toast): void {
    const i = this.shown.indexOf(toast);
    if (i < 0) return;
    this.shown.splice(i, 1);
    clearTimeout(toast.timer);
    toast.el.remove();
  }
}

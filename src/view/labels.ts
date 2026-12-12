import * as THREE from 'three';

/** A DOM text label pinned to a point in the world. */
export interface Label {
  readonly el: HTMLDivElement;
  /** World position the label's bottom centre sits on. */
  readonly at: THREE.Vector3;
  visible: boolean;
  /** Hidden along with this object (a station that isn't revealed yet). */
  owner?: THREE.Object3D;
}

/** Anything that hands out labels: Labels itself, or a scope that ties them to an owner. */
export interface LabelMaker {
  add(className?: string): Label;
}

interface Floater {
  el: HTMLDivElement;
  at: THREE.Vector3;
  age: number;
}

interface Placed {
  label: Label;
  x: number;
  y: number;
  w: number;
  /** Distance from the middle of the screen. */
  d: number;
}

const FLOAT_S = 0.9;
/** HUD controls a world label never shows under (it hides instead of printing through them). */
const HUD_BLOCKERS = '.hud-wallet > *, .hud-objective, .hud-buttons > *, .hud-drop';
/** How often the HUD controls' boxes are measured again (they move only when their text or the screen changes). */
const BLOCKERS_EVERY_S = 0.5;
/** Opacity of a label over the player, so the character stays in sight. */
const OVER_PLAYER_OPACITY = '0.3';
/** The player's height and half-width, in world units, for the box labels fade over. */
const PLAYER_TALL = 1.9;
const PLAYER_HALF_W = 0.45;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
/** Gap kept between a pad title and the screen edge. */
const EDGE_PX = 4;
/** Labels anchored this close to a screen edge are measured and slid inwards if they'd be cut off. */
const EDGE_CHECK_PX = 160;
/** Height of a pad title box, near enough, for overlap checks. */
const PAD_TITLE_H = 40;
const MAX_COINS = 8;
/** Furthest (px) a truck's order bubble slides down to clear the HUD before it hides instead. */
const ORDER_SLIDE_PX = 90;

/**
 * World-pinned DOM text (prices, orders, "+$12"). HTML text stays sharp and readable at any canvas
 * resolution, which matters at 800×450.
 */
export class Labels implements LabelMaker {
  private readonly layer: HTMLDivElement;
  private readonly labels: Label[] = [];
  private floaters: Floater[] = [];
  private readonly v = new THREE.Vector3();
  private readonly sizes = new WeakMap<HTMLElement, { text: string; w: number; h: number }>();
  /** The HUD controls' boxes, in the layer's coordinates. */
  private blockers: Box[] = [];
  private blockersAge = Infinity;
  private blockersSize = '';
  /** Where the player stands (feet), for fading labels that would hide them; unset in the menu. */
  readonly player = new THREE.Vector3();
  playerShown = false;
  private readonly v2 = new THREE.Vector3();

  constructor(private readonly parent: HTMLElement) {
    this.layer = document.createElement('div');
    this.layer.className = 'labels3d';
    // First in the UI layer, so the HUD, cards and banners always draw over world labels.
    parent.prepend(this.layer);
  }

  add(className = ''): Label {
    const el = document.createElement('div');
    el.className = `label3d ${className}`;
    this.layer.append(el);
    const label = { el, at: new THREE.Vector3(), visible: true };
    this.labels.push(label);
    return label;
  }

  /** A label maker whose labels hide whenever `owner` (or anything above it) is hidden. */
  scoped(owner: THREE.Object3D): LabelMaker {
    return {
      add: (className = '') => {
        const label = this.add(className);
        label.owner = owner;
        return label;
      },
    };
  }

  /** "+$12" rising from a world point and fading out. */
  floating(text: string, at: THREE.Vector3, className = 'cash'): void {
    const el = document.createElement('div');
    el.className = `label3d float ${className}`;
    el.textContent = text;
    this.layer.append(el);
    this.floaters.push({ el, at: at.clone(), age: 0 });
  }

  /**
   * Coins that pop out of a world point and fly into the HUD's cash counter, which bumps as they land.
   * More money, more coins (up to `MAX_COINS`).
   */
  coinBurst(at: THREE.Vector3, camera: THREE.Camera, width: number, height: number, value: number): void {
    const target = document.querySelector('.hud-coin');
    if (!target) return;
    this.v.copy(at).project(camera);
    if (this.v.z > 1) return;
    const sx = (this.v.x * 0.5 + 0.5) * width;
    const sy = (-this.v.y * 0.5 + 0.5) * height;
    const layerBox = this.layer.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    const tx = box.left + box.width / 2 - layerBox.left;
    const ty = box.top + box.height / 2 - layerBox.top;
    const count = Math.max(1, Math.min(MAX_COINS, Math.round(Math.sqrt(value))));
    for (let i = 0; i < count; i++) {
      const coin = document.createElement('div');
      coin.className = 'fly-coin';
      this.layer.append(coin);
      // Pop outwards first, then sweep to the counter.
      const a = Math.random() * Math.PI * 2;
      const pop = 18 + Math.random() * 22;
      const delay = i * 40;
      coin.animate(
        [
          { transform: `translate(${sx}px, ${sy}px) scale(0.4)` },
          { transform: `translate(${sx + Math.cos(a) * pop}px, ${sy + Math.sin(a) * pop - 20}px) scale(1)`, offset: 0.3 },
          { transform: `translate(${tx}px, ${ty}px) scale(0.7)` },
        ],
        { duration: 650, delay, easing: 'cubic-bezier(0.5, 0, 0.75, 0)', fill: 'backwards' },
      ).onfinish = () => {
        coin.remove();
        const chip = target.closest('.hud-chip');
        chip?.classList.remove('bump');
        // Restart the bump animation.
        void (chip as HTMLElement | null)?.offsetWidth;
        chip?.classList.add('bump');
      };
    }
  }

  /** Order bubbles slid below the HUD this frame (slideBelow), so they don't pile up on each other. */
  private readonly slid: Box[] = [];

  update(camera: THREE.Camera, width: number, height: number, dt: number): void {
    this.measureBlockers(width, height, dt);
    const player = this.playerBox(camera, width, height);
    const pads: Placed[] = [];
    this.slid.length = 0;
    for (const label of this.labels) {
      const at = label.visible && label.el.textContent !== '' && shown(label.owner) ? this.project(label.at, camera, width, height) : null;
      if (at && label.el.classList.contains('pad-title')) {
        // Pad titles are boxes: keep them on screen (only for pads that are), and settle overlaps below.
        if (at.x < 0 || at.x > width) {
          label.el.style.display = 'none';
          continue;
        }
        const w = this.widthOf(label.el);
        pads.push({ label, x: Math.min(Math.max(at.x, w / 2 + EDGE_PX), width - w / 2 - EDGE_PX), y: at.y, w, d: Math.hypot(at.x - width / 2, at.y - height / 2) });
        continue;
      }
      if (at && at.x >= 0 && at.x <= width && (at.x < EDGE_CHECK_PX || at.x > width - EDGE_CHECK_PX) && !label.el.classList.contains('float')) {
        // Near a screen edge, slid inwards so no text is cut off (only these few are measured).
        const w = this.widthOf(label.el);
        at.x = Math.min(Math.max(at.x, w / 2 + EDGE_PX), width - w / 2 - EDGE_PX);
      }
      // A truck's order is worth keeping in view: one tucked under the objective bar slides down below it,
      // over its truck, when that's only a little way.
      if (at && label.el.classList.contains('order')) this.slideBelow(label.el, at);
      // Never printed through a HUD control: hidden while under one.
      const show = at !== null && !this.overlaps(label.el, at.x, at.y, this.blockers);
      if (show) {
        this.move(label.el, at.x, at.y);
        this.fade(label.el, at.x, at.y, player);
      }
      label.el.style.display = show ? '' : 'none';
    }
    // Where pad titles overlap (packed pads on a narrow phone screen), the one nearest the middle of the
    // screen, where the player is, wins and the others hide until the player walks closer.
    pads.sort((a, b) => a.d - b.d);
    const kept: Placed[] = [];
    for (const p of pads) {
      const clash =
        kept.some((k) => Math.abs(k.x - p.x) < (k.w + p.w) / 2 + 2 && Math.abs(k.y - p.y) < PAD_TITLE_H) ||
        this.overlaps(p.label.el, p.x, p.y, this.blockers);
      if (!clash) {
        kept.push(p);
        this.move(p.label.el, p.x, p.y);
        this.fade(p.label.el, p.x, p.y, player);
      }
      p.label.el.style.display = clash ? 'none' : '';
    }
    this.floaters = this.floaters.filter((f) => {
      f.age += dt;
      if (f.age >= FLOAT_S) {
        f.el.remove();
        return false;
      }
      const k = f.age / FLOAT_S;
      this.place(f.el, f.at, camera, width, height, -50 * (1 - (1 - k) * (1 - k)));
      f.el.style.opacity = String(1 - k * k);
      return true;
    });
  }

  /** Positions `el` over world point `at`; false when it's behind the camera. */
  private place(el: HTMLElement, at: THREE.Vector3, camera: THREE.Camera, width: number, height: number, liftPx: number): boolean {
    const p = this.project(at, camera, width, height);
    if (p) this.move(el, p.x, p.y + liftPx);
    return p !== null;
  }

  /** Screen position of a world point, or null when it's behind the camera. */
  private project(at: THREE.Vector3, camera: THREE.Camera, width: number, height: number): { x: number; y: number } | null {
    this.v.copy(at).project(camera);
    if (this.v.z > 1) return null;
    return { x: (this.v.x * 0.5 + 0.5) * width, y: (-this.v.y * 0.5 + 0.5) * height };
  }

  private move(el: HTMLElement, x: number, y: number): void {
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
  }

  /** A label's width, measured again only when its text changes (measuring every frame forces layout). */
  private widthOf(el: HTMLElement): number {
    return this.sizeOf(el).w;
  }

  private sizeOf(el: HTMLElement): { w: number; h: number } {
    const cached = this.sizes.get(el);
    if (cached && cached.text === el.textContent) return cached;
    const shownBefore = el.style.display;
    el.style.display = '';
    const size = { text: el.textContent ?? '', w: el.offsetWidth, h: el.offsetHeight };
    el.style.display = shownBefore;
    this.sizes.set(el, size);
    return size;
  }

  /** Measures the HUD controls again now and then, and whenever the screen changes size. */
  private measureBlockers(width: number, height: number, dt: number): void {
    this.blockersAge += dt;
    const size = `${width}x${height}`;
    if (this.blockersAge < BLOCKERS_EVERY_S && size === this.blockersSize) return;
    this.blockersAge = 0;
    this.blockersSize = size;
    const origin = this.layer.getBoundingClientRect();
    this.blockers = [];
    for (const el of this.parent.querySelectorAll(HUD_BLOCKERS)) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      this.blockers.push({ left: r.left - origin.left, top: r.top - origin.top, right: r.right - origin.left, bottom: r.bottom - origin.top });
    }
  }

  /** The player's box on screen, or null when there's no player to keep in sight. */
  private playerBox(camera: THREE.Camera, width: number, height: number): Box | null {
    if (!this.playerShown) return null;
    const feet = this.project(this.player, camera, width, height);
    const head = this.project(this.v2.copy(this.player).setY(PLAYER_TALL), camera, width, height);
    if (!feet || !head) return null;
    const half = ((feet.y - head.y) / PLAYER_TALL) * PLAYER_HALF_W;
    return { left: feet.x - half, top: head.y, right: feet.x + half, bottom: feet.y };
  }

  /**
   * Whether a label at (x, y) (its bottom centre) overlaps any of `boxes`. Only labels anchored near one
   * are measured, so most labels cost nothing here.
   */
  private overlaps(el: HTMLElement, x: number, y: number, boxes: readonly Box[]): boolean {
    const near = boxes.filter((b) => x > b.left - 160 && x < b.right + 160 && y > b.top - 4 && y < b.bottom + 90);
    if (near.length === 0) return false;
    const { w, h } = this.sizeOf(el);
    const left = x - w / 2;
    const right = x + w / 2;
    const top = y - h;
    return near.some((b) => left < b.right && right > b.left && top < b.bottom && y > b.top);
  }

  /** Moves a label at `at` down out from under the HUD controls it overlaps, if that's at most ORDER_SLIDE_PX. */
  private slideBelow(el: HTMLElement, at: { x: number; y: number }): void {
    if (!this.overlaps(el, at.x, at.y, this.blockers)) return;
    const { w, h } = this.sizeOf(el);
    const left = at.x - w / 2;
    const right = at.x + w / 2;
    const under = this.blockers.filter((b) => left < b.right && right > b.left && at.y - h < b.bottom && at.y > b.top);
    const y = Math.max(...under.map((b) => b.bottom)) + h + 4;
    if (y - at.y > ORDER_SLIDE_PX) return;
    // They'd all line up under the bar: the first keeps the spot, any it would cover hide as before.
    const box = { left, top: y - h, right, bottom: y };
    if (this.slid.some((b) => box.left < b.right && box.right > b.left && box.top < b.bottom && box.bottom > b.top)) return;
    this.slid.push(box);
    at.y = y;
  }

  /** Fades a label that covers the player, so the character stays in sight behind it. */
  private fade(el: HTMLElement, x: number, y: number, player: Box | null): void {
    const over = player !== null && this.overlaps(el, x, y, [player]);
    const opacity = over ? OVER_PLAYER_OPACITY : '';
    if (el.style.opacity !== opacity) el.style.opacity = opacity;
  }
}

/** Whether an object and all its parents are visible (true for no object). */
function shown(owner: THREE.Object3D | undefined): boolean {
  for (let o: THREE.Object3D | null | undefined = owner; o; o = o.parent) if (!o.visible || o.userData.hideLabels) return false;
  return true;
}

// The Customize editor, like Cannon Catch Brainrot's profile editor: your name and your character's look (a
// hat and its colour, glasses, and the colours of skin, hair, shirt, trousers and shoes), with a live 3D preview
// you can drag to turn. Opened from the HUD's profile button, the settings window and the main menu. Nothing
// changes until Save; Cancel or Esc leaves the look as it was.
import * as THREE from 'three';
import { isEscape } from '../keys';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CONTRACTS } from '../data/endgame';
import { GLASSES, HAT_COLORS, HATS, LOOK_OPTIONS, LOOK_PARTS, NAME_MAX, cleanName, lookRewardNeeds, type Look, type LookReward } from '../data/looks';
import { t, type StringKey } from '../i18n';
import type { Models } from '../view/assets';
import { Character } from '../view/character';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

/** How fast the preview turns by itself (radians per second), and per pixel dragged. */
const SPIN = { idle: 0.45, drag: 0.012 } as const;

export class ProfileEditor {
  private readonly root = el('div', 'profile');
  private readonly canvas = el('canvas', 'profile-canvas');
  private readonly nameInput = el('input', 'profile-input');
  private readonly repaints: (() => void)[] = [];
  private draft!: Look;
  private shown = false;
  private onClose?: () => void;
  // The preview, made the first time the editor opens and kept for later.
  private renderer?: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(26, 1, 0.1, 30);
  private readonly turntable = new THREE.Group();
  private character?: Character;
  private yaw = -0.5;
  private dragX: number | null = null;
  private lastAt = 0;
  private frame = 0;

  constructor(
    layer: HTMLElement,
    private readonly models: Models,
    private readonly current: () => { look: Look; name: string },
    private readonly save: (look: Look, name: string) => void,
    /** Big contracts filled so far: some looks are earned with them (data/looks.ts LOOK_REWARDS). */
    private readonly contractsDone: () => number = () => 0,
  ) {
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', t('profile.title'));
    const card = el('div', 'profile-card');

    // Left: the character turning on its stand, and the name under it.
    const stage = el('div', 'profile-stage');
    stage.append(this.canvas, el('span', 'profile-drag', t('profile.drag')));
    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragX = e.clientX;
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (this.dragX === null) return;
      this.yaw += (e.clientX - this.dragX) * SPIN.drag;
      this.dragX = e.clientX;
    });
    const endDrag = () => (this.dragX = null);
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
    const name = el('label', 'profile-name');
    this.nameInput.type = 'text';
    this.nameInput.maxLength = NAME_MAX;
    this.nameInput.placeholder = t('profile.namePlaceholder');
    this.nameInput.autocomplete = 'off';
    this.nameInput.spellcheck = false;
    name.append(el('span', 'profile-lb', t('profile.name')), this.nameInput);
    const side = el('div', 'profile-side');
    side.append(stage, name);

    // Right: a row per choice.
    const rows = el('div', 'profile-rows');
    // A look earned with contracts stays locked, showing how many it takes, until they're filled.
    const lock = (b: HTMLButtonElement, part: LookReward['part'], value: number | string) => {
      const need = lookRewardNeeds(part, value, CONTRACTS.rewardsAt);
      const locked = need > this.contractsDone();
      b.disabled = locked;
      b.classList.toggle('locked', locked);
      if (locked) {
        b.dataset.need = String(need);
        b.title = t('look.locked', { count: need });
      } else {
        delete b.dataset.need;
        b.removeAttribute('title');
      }
    };
    const chips = (title: string, options: readonly string[], prefix: 'hat' | 'glasses', read: () => string, write: (v: string) => void) => {
      const row = el('div', 'profile-row');
      row.append(el('span', 'profile-lb', title));
      const list = el('div', 'profile-chips');
      const buttons = options.map((option) => {
        const b = el('button', 'profile-chip', t(`${prefix}.${option}` as StringKey));
        b.type = 'button';
        b.addEventListener('click', () => {
          write(option);
          this.changed();
        });
        list.append(b);
        return [option, b] as const;
      });
      this.repaints.push(() => {
        for (const [option, b] of buttons) {
          b.classList.toggle('on', option === read());
          lock(b, prefix, option);
        }
      });
      row.append(list);
      rows.append(row);
    };
    const swatches = (title: string, colors: readonly number[], read: () => number, write: (v: number) => void, part?: 'hatColor' | 'shirt') => {
      const row = el('div', 'profile-row');
      row.append(el('span', 'profile-lb', title));
      const list = el('div', 'profile-swatches');
      const buttons = colors.map((color) => {
        const b = el('button', 'profile-swatch');
        b.type = 'button';
        b.style.background = hex(color);
        b.setAttribute('aria-label', `${title} ${hex(color)}`);
        b.addEventListener('click', () => {
          write(color);
          this.changed();
        });
        list.append(b);
        return [color, b] as const;
      });
      this.repaints.push(() => {
        for (const [color, b] of buttons) {
          b.classList.toggle('on', color === read());
          if (part) lock(b, part, color);
        }
      });
      row.append(list);
      rows.append(row);
    };
    chips(t('look.hat'), HATS, 'hat', () => this.draft.hat, (v) => (this.draft.hat = v as Look['hat']));
    swatches(t('look.hatColor'), HAT_COLORS, () => this.draft.hatColor, (v) => (this.draft.hatColor = v), 'hatColor');
    chips(t('look.glasses'), GLASSES, 'glasses', () => this.draft.glasses, (v) => (this.draft.glasses = v as Look['glasses']));
    for (const part of LOOK_PARTS) {
      swatches(t(`look.${part}` as StringKey), LOOK_OPTIONS[part], () => this.draft[part], (v) => (this.draft[part] = v), part === 'shirt' ? 'shirt' : undefined);
    }

    const body = el('div', 'profile-body');
    body.append(side, rows);

    // Cancel and Save, the same size side by side.
    const actions = el('div', 'profile-actions');
    const cancel = el('button', 'profile-btn profile-cancel', t('profile.cancel'));
    cancel.type = 'button';
    cancel.addEventListener('click', () => this.close(false));
    const saveBtn = el('button', 'profile-btn profile-save', t('profile.save'));
    saveBtn.type = 'button';
    saveBtn.addEventListener('click', () => this.close(true));
    actions.append(cancel, saveBtn);

    card.append(el('h2', 'profile-title', t('profile.title')), body, actions);
    this.root.append(card);
    // Taps here never reach the joystick underneath.
    this.root.addEventListener('pointerdown', (e) => e.stopPropagation());
    layer.append(this.root);
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('resize', () => this.shown && this.fit());
  }

  get open(): boolean {
    return this.shown;
  }

  /** Opens the editor on the current look and name; `onClose` runs when it closes, saved or not. */
  show(onClose?: () => void): void {
    if (this.shown) return;
    const { look, name } = this.current();
    this.draft = { ...look };
    this.nameInput.value = name;
    this.onClose = onClose;
    this.shown = true;
    this.root.hidden = false;
    document.body.classList.add('profile-open');
    this.repaint();
    this.setUpPreview();
    this.fit();
    this.character?.setLook(this.draft);
    this.lastAt = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private close(saved: boolean): void {
    if (!this.shown) return;
    this.shown = false;
    this.root.hidden = true;
    document.body.classList.remove('profile-open');
    cancelAnimationFrame(this.frame);
    this.dragX = null;
    if (saved) this.save({ ...this.draft }, cleanName(this.nameInput.value));
    const done = this.onClose;
    this.onClose = undefined;
    done?.();
  }

  private changed(): void {
    this.repaint();
    this.character?.setLook(this.draft);
  }

  private repaint(): void {
    for (const paint of this.repaints) paint();
  }

  /** The preview's renderer, lights and character, made once. */
  private setUpPreview(): void {
    if (this.renderer) return;
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true });
    } catch (err) {
      console.warn('Customize preview unavailable', err);
      return;
    }
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.05;
    r.setClearColor(0x000000, 0);
    const pmrem = new THREE.PMREMGenerator(r);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environmentIntensity = 0.45;
    this.scene.add(new THREE.HemisphereLight(0xdff0ff, 0x7a6a50, 1.25));
    const sun = new THREE.DirectionalLight(0xfff1d8, 2.4);
    sun.position.set(-2, 4, 4);
    this.scene.add(sun);
    // A round stand under the character.
    const stand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.68, 0.12, 40),
      new THREE.MeshStandardMaterial({ color: 0xffc21a, roughness: 0.6 }),
    );
    stand.position.y = -0.06;
    this.turntable.add(stand);
    this.character = new Character(this.models, 'player');
    this.turntable.add(this.character.root);
    this.scene.add(this.turntable);
    this.camera.position.set(0, 1.05, 4.6);
    this.camera.lookAt(0, 0.78, 0);
  }

  /** Sizes the preview to its box. */
  private fit(): void {
    const r = this.renderer;
    if (!r) return;
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    r.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private tick = (now: number): void => {
    if (!this.shown) return;
    const dt = Math.min(0.1, (now - this.lastAt) / 1000);
    this.lastAt = now;
    if (this.dragX === null) this.yaw += SPIN.idle * dt;
    this.turntable.rotation.y = this.yaw;
    this.character?.update(dt, 0, 0, []);
    this.renderer?.render(this.scene, this.camera);
    this.frame = requestAnimationFrame(this.tick);
  };

  /** While it's open the game gets no keys (typing the name still works); Esc cancels, Enter saves. */
  private onKey = (e: KeyboardEvent): void => {
    if (!this.shown) return;
    e.stopImmediatePropagation();
    if (isEscape(e)) {
      e.preventDefault();
      this.close(false);
    } else if ((e.code === 'Enter' || e.code === 'NumpadEnter') && e.target === this.nameInput) {
      e.preventDefault();
      this.close(true);
    }
  };
}

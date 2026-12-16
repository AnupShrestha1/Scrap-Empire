// The late game in the yard (data/endgame.ts): the contract dock, with its flatbed, its bubble of wanted
// products and a shelf of trophies, and the statue: the player's own character, giant, rising out of its
// plinth stage by stage, stone while it's built and gold once it's finished.
import * as THREE from 'three';
import { CONTRACTS, MONUMENT } from '../data/endgame';
import type { Look } from '../data/looks';
import type { ProductId } from '../data/items';
import { money, t } from '../i18n';
import type { Simulation } from '../sim/simulation';
import { secondsToTicks } from '../sim/state';
import type { DockDef, MonumentDef } from '../sim/stations';
import { nextStage, stageOpen, stageReady } from '../sim/systems/monument';
import { bakedModel, type Models } from './assets';
import { Character } from './character';
import { centre, padTitle, type View } from './common';
import { showItem } from './itemIcons';
import type { Label, LabelMaker } from './labels';
import { mat, PadProp, setText } from './props';

const GOLD = 0xffc84a;
const STONE = 0xb9b4a8;
/** Trophies shown on the dock's shelf; past this the count says the rest. */
const SHELF = 10;

/** A bubble row per product: its picture and how many are in. */
function rows(bubble: Label, count: number): { pic: HTMLElement; text: HTMLElement; row: HTMLElement }[] {
  return Array.from({ length: count }, () => {
    const row = document.createElement('span');
    row.className = 'order-row';
    const pic = document.createElement('i');
    pic.className = 'item-pic';
    const text = document.createElement('span');
    row.append(pic, text);
    bubble.el.append(row);
    return { pic, text, row };
  });
}

/** Fills the rows with products and counts (have/want); spare rows hide. */
function fillRows(list: ReturnType<typeof rows>, entries: [ProductId, number, number][]): void {
  list.forEach((r, i) => {
    const e = entries[i];
    r.row.style.display = e ? '' : 'none';
    if (!e) return;
    showItem(r.pic, e[0]);
    setText({ el: r.text }, t('bay.waiting', { have: e[1], want: e[2] }));
  });
}

function trophy(): THREE.Group {
  const g = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.25, metalness: 0.85 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.16), mat(0x3b3e4a));
  base.position.y = 0.03;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.04, 0.1, 8), gold);
  stem.position.y = 0.11;
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.04, 0.14, 12), gold);
  cup.position.y = 0.23;
  g.add(base, stem, cup);
  g.traverse((o) => (o.castShadow = true));
  return g;
}

/** The contract dock: a flatbed waits while a contract is on, under a bubble of what it still wants. */
export class DockView implements View {
  private readonly truck: THREE.Object3D;
  private readonly bubble: Label;
  private readonly list: ReturnType<typeof rows>;
  private readonly patience: HTMLElement;
  private readonly title: Label;
  private readonly trophies: THREE.Object3D[] = [];
  private shown = -1;

  constructor(scene: THREE.Object3D, models: Models, labels: LabelMaker, private readonly def: DockDef) {
    const c = centre(def.rect);
    this.truck = new THREE.Group().add(bakedModel(models, 'buyerTruck', 3));
    this.truck.rotation.y = Math.PI / 2;
    this.truck.position.set(def.zones.load.x + def.zones.load.w / 2, 0, c.z);
    // A gold stripe along the truck, so the contract truck stands apart from the buyers'.
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 1.02), new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.3, metalness: 0.7 }));
    stripe.position.set(this.truck.position.x - 0.2, 0.55, c.z);
    this.truck.userData.stripe = stripe;
    scene.add(this.truck, stripe, new PadProp(def.zones.load.w, def.zones.load.h, '★', 0xd9a21b).placeOn(def.zones.load).root);

    // The trophy shelf at the dock's west end: a plank on two legs, cups along it.
    const shelfX = def.rect.x + 0.5;
    const plank = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.9), mat(0x8a6a48));
    plank.position.set(shelfX, 0.5, c.z);
    plank.castShadow = true;
    scene.add(plank);
    for (let i = 0; i < SHELF; i++) {
      const cup = trophy();
      cup.position.set(shelfX + (i % 2 === 0 ? -0.11 : 0.11), 0.54, c.z - 0.36 + Math.floor(i / 2) * 0.18);
      cup.visible = false;
      scene.add(cup);
      this.trophies.push(cup);
    }

    this.title = labels.add('area-title');
    this.title.at.set(c.x, 1.6, c.z - 0.3);
    this.bubble = labels.add('bubble order');
    this.list = rows(this.bubble, Math.max(...CONTRACTS.products));
    const bar = document.createElement('i');
    bar.className = 'patience';
    this.patience = document.createElement('i');
    bar.append(this.patience);
    this.bubble.el.append(bar);
    this.bubble.at.set(this.truck.position.x, 2.6, c.z);
  }

  update(sim: Simulation): void {
    const { contract, contractsDone } = sim.state;
    const active = contract.phase === 'active';
    this.truck.visible = active;
    (this.truck.userData.stripe as THREE.Object3D).visible = active;
    this.bubble.visible = active;
    if (contractsDone !== this.shown) {
      this.shown = contractsDone;
      this.trophies.forEach((cup, i) => (cup.visible = i < contractsDone));
    }
    setText(this.title, contractsDone > 0 ? `${t('dock.title')} · ${t('dock.trophies', { count: contractsDone })}` : t('dock.title'));
    if (!active) return;
    fillRows(
      this.list,
      (Object.entries(contract.wants) as [ProductId, number][]).map(([p, n]) => [p, contract.have[p] ?? 0, n]),
    );
    const left = contract.timer / secondsToTicks(CONTRACTS.durationS);
    this.patience.style.width = `${Math.round(left * 100)}%`;
    this.patience.classList.toggle('low', left < 0.25);
  }

  /** The flatbed, where loaded products go. */
  get loadPoint(): THREE.Vector3 {
    return this.truck.position.clone().add(new THREE.Vector3(-0.6, 1.1, 0));
  }
}

/**
 * The statue's plot: a plinth with the player's character standing on it at giant size, shown from the feet
 * up as far as it's built (each stage a fifth, and the stage being worked on growing as its products come
 * in), inside scaffolding until it's finished. Stone while it's built, gold when complete.
 */
export class MonumentView implements View {
  private readonly figure: Character;
  private readonly cut = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
  private readonly stone: THREE.MeshStandardMaterial;
  private readonly gold: THREE.MeshStandardMaterial;
  private readonly scaffold = new THREE.Group();
  private readonly title: Label;
  private readonly pad: Label;
  private readonly bubble: Label;
  private readonly list: ReturnType<typeof rows>;
  private readonly base: number;
  private readonly height: number;
  private shownFinish: 'stone' | 'gold' | null = null;
  private look: Look | null = null;
  private dressed: Look | null = null;
  private shown = 0;

  constructor(
    scene: THREE.Object3D,
    models: Models,
    labels: LabelMaker,
    private readonly def: MonumentDef,
  ) {
    const c = centre(def.rect);
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(def.rect.w - 0.6, 0.6, def.rect.h - 0.4), mat(0x8f8a80));
    plinth.position.set(c.x, 0.3, c.z);
    plinth.castShadow = plinth.receiveShadow = true;
    const step = new THREE.Mesh(new THREE.BoxGeometry(def.rect.w - 0.2, 0.2, def.rect.h), mat(0x76726a));
    step.position.set(c.x, 0.1, c.z);
    step.receiveShadow = true;
    scene.add(plinth, step);
    this.base = 0.6;

    this.stone = new THREE.MeshStandardMaterial({ color: STONE, roughness: 0.9, clippingPlanes: [this.cut] });
    this.gold = new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.25, metalness: 0.85, clippingPlanes: [this.cut] });
    this.figure = new Character(models, 'player');
    this.figure.root.scale.setScalar(2.6);
    // Struck in the idle pose (a moment into it, so the animation has posed the bones), facing the camera.
    this.figure.update(0.05, c.x, c.z, []);
    this.figure.root.position.set(c.x, this.base, c.z);
    this.figure.root.traverse((o) => (o.castShadow = true));
    scene.add(this.figure.root);
    this.figure.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.figure.root, true);
    this.height = Math.max(1, box.max.y - this.base) + 0.6;

    // Scaffolding: a pole at each corner and rails at two heights.
    const wood = mat(0xc9a36a);
    const [w, d] = [def.rect.w - 0.3, def.rect.h - 0.2];
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.08, this.height + 0.6, 0.08), wood);
      pole.position.set(c.x + (sx * w) / 2, (this.height + 0.6) / 2, c.z + (sz * d) / 2);
      this.scaffold.add(pole);
    }
    for (const y of [1.4, 2.6]) {
      for (const sz of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, 0.06), wood);
        rail.position.set(c.x, y, c.z + (sz * d) / 2);
        this.scaffold.add(rail);
      }
      for (const sx of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, d), wood);
        rail.position.set(c.x + (sx * w) / 2, y, c.z);
        this.scaffold.add(rail);
      }
    }
    scene.add(this.scaffold, new PadProp(def.zones.deliver.w, def.zones.deliver.h, '★', 0xd9a21b).placeOn(def.zones.deliver).root);

    this.title = labels.add('area-title');
    this.title.at.set(c.x, this.height + 1.2, c.z);
    this.pad = labels.add('pad-title');
    this.pad.at.copy(centre(def.zones.deliver, 0.7));
    this.bubble = labels.add('bubble order');
    this.list = rows(this.bubble, Math.max(...MONUMENT.stages.map((s) => Object.keys(s.needs).length)));
    this.bubble.at.set(c.x, 2.2, c.z + 1.2);
  }

  /** Dresses the statue in the player's look (its hat and glasses; the colours are stone or gold). */
  setLook(look: Look): void {
    this.look = look;
  }

  update(sim: Simulation, dt: number): void {
    const { monument } = sim.state;
    const total = MONUMENT.stages.length;
    const done = monument.stage >= total;
    if (this.look && this.look !== this.dressed) {
      this.figure.setLook(this.look);
      this.dressed = this.look;
      this.shownFinish = null;
    }
    const finish = done ? 'gold' : 'stone';
    if (finish !== this.shownFinish) {
      this.shownFinish = finish;
      const m = finish === 'gold' ? this.gold : this.stone;
      this.figure.root.traverse((o) => {
        if (o instanceof THREE.Mesh) o.material = m;
      });
    }
    // How far up it's built: whole stages, and the open one by its share of products delivered.
    const stage = nextStage(sim.state);
    let part = 0;
    if (stage && stageOpen(sim.state)) {
      const needs = Object.entries(stage.needs) as [ProductId, number][];
      const want = needs.reduce((a, [, n]) => a + n, 0);
      const have = needs.reduce((a, [p, n]) => a + Math.min(n, monument.have[p] ?? 0), 0);
      part = (have / want) * 0.8 + (stageReady(sim.state) ? (monument.paid / stage.cost) * 0.2 : 0);
    }
    const target = done ? 1 : (monument.stage + part) / total;
    this.shown += (target - this.shown) * Math.min(1, dt * 3);
    // Finished, nothing is cut away (the hat on top included).
    this.cut.constant = done ? 1000 : this.base + 0.02 + this.shown * this.height;
    this.figure.root.visible = this.shown > 0.002;
    this.scaffold.visible = !done;

    setText(this.title, `${t('statue.title')} · ${done ? t('statue.done') : t('statue.stage', { stage: monument.stage, total })}`);
    const bonus = Math.round(MONUMENT.priceBonusPerStage * monument.stage * 100);
    if (done || !stage) {
      padTitle(this.pad, t('statue.done'), t('statue.bonus', { bonus }), false);
      this.bubble.visible = false;
      return;
    }
    if (!stageOpen(sim.state)) {
      padTitle(this.pad, t('statue.pay', { stage: monument.stage + 1 }), t('hud.level', { level: stage.level }), true);
      this.bubble.visible = false;
      return;
    }
    if (stageReady(sim.state)) {
      padTitle(this.pad, t('statue.pay', { stage: monument.stage + 1 }), money(stage.cost - monument.paid), false);
      this.bubble.visible = false;
      return;
    }
    padTitle(this.pad, t('statue.bring'), bonus > 0 ? t('statue.bonus', { bonus }) : t('statue.stage', { stage: monument.stage + 1, total }), false);
    this.bubble.visible = true;
    fillRows(
      this.list,
      (Object.entries(stage.needs) as [ProductId, number][]).map(([p, n]) => [p, Math.min(n, monument.have[p] ?? 0), n]),
    );
  }

  /** Where delivered products fly to. */
  get deliverPoint(): THREE.Vector3 {
    return centre(this.def.rect, 1.2);
  }
}

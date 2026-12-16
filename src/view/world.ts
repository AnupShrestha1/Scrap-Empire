import { isTouchDevice } from '../device';
import { gameProgress } from '../data/balance';
import * as THREE from 'three';
import { FrameBudget, qualityLevels, type QualityLevel } from './quality';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { VIEW } from '../config';
import type { GameContext } from '../context';
import { cash, itemName, money, t, upgradeName } from '../i18n';
import type { SimEvent } from '../sim/events';
import type { Models } from './assets';
import { Character } from './character';
import { FieldView } from './field';
import { Ground } from './ground';
import { drawItemIcons } from './itemIcons';
import { Labels } from './labels';
import { ITEM_IDS } from '../data/items';
import { PLAYER_PLACE } from '../sim/events';
import { centre, type View } from './common';
import { Flyers, Puffs, Shockwaves, type Target } from './fx';
import { OFFLINE, STAFF } from '../data/balance';
import { upgradeCost } from '../data/upgrades';
import type { Rect } from '../sim/stations';
import { LOOK_REWARDS, type Look, type LookReward } from '../data/looks';
import { MONUMENT } from '../data/endgame';
import { RingGauge } from './props';
import { createStationViews, HintArrow, lineName, StaffView, type StationViews } from './stations';
import { RecipeCard } from '../ui/recipes';
import { StockCard } from '../ui/stock';
import { Banner } from '../ui/banner';
import { MoveHint } from '../ui/move-hint';
import { staffAreas } from '../sim/systems/staff';
import { OfflineCard } from '../ui/offline';
import type { OfflineResult } from '../sim/offline';
import { Reveal } from './reveal';
import type { StringKey } from '../i18n';
import { unlockedMetals } from '../sim/effective';
import type { MetalId } from '../data/items';

/** How far (tiles) from the player a station's routine sounds still play. */
const NEAR_TILES = 9;

/** Where the sun sits, relative to the point the camera looks at. */
const SUN_OFFSET = { x: -10, y: 22, z: 8 };
/** The shadow box covers the visible ground and things on it up to `height`, plus `margin` tiles all round. */
const SHADOW_FIT = { height: 3, margin: 1.5 };

/** How long the camera looks at something newly unlocked, and how fast it swings there. */
const PAN_S = 2.4;
const PAN_RATE = 3;

/** The main menu's camera: how far out it pulls, and how gently it moves. */
const MENU_ZOOM = 1.35;
const MENU_RATE = 1.2;
/** Pick-ups closer together than this keep a combo going. */
const COMBO_WINDOW_MS = 700;
/** A run of at least this many pick-ups ends with a chime. */
const COMBO_CHIME = 5;
/** Least time between two "Full!" bubbles. */
const FULL_GAP_MS = 1500;

/** Level-ups big enough for CrazyGames' happytime, which asks to be used sparingly: factory, titanium, platinum, top level. */
const HAPPY_LEVELS: ReadonlySet<number> = new Set([3, 5, 7, 10]);

/** Draws the yard in 3D from simulation state, and feeds input into the simulation each frame. */
export class World {
  readonly renderer: THREE.WebGLRenderer;
  private readonly ground: Ground;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(VIEW.fov, 1, 0.5, 200);
  private readonly sun = new THREE.DirectionalLight(0xfff1d8, 2.6);
  private readonly labels: Labels;
  readonly player: Character;
  /** The stand-still timer over the player's head on sell, upgrade, build and hire pads. */
  private readonly charge = new RingGauge();
  private readonly views: View[] = [];
  private readonly staff: StaffView;
  private readonly stations: StationViews;
  /** Dust on the ground, and exhaust and build smoke. */
  private readonly dust = new Puffs(0xd9c29a);
  private readonly smoke = new Puffs(0xcfd3da);
  private readonly flyers = new Flyers(ITEM_IDS);
  /** Golden sparkle where a rare metal turns up. */
  private readonly sparkle = new Puffs(0xffe27a, 60);
  /** The ring that spreads across a pad when something is bought on it. */
  private readonly rings = new Shockwaves(0xffd23f);
  private readonly recipeCard: RecipeCard;
  private readonly stockCard: StockCard;
  private readonly reveal: Reveal;
  private readonly banner: Banner;
  private readonly moveHint: MoveHint;
  private readonly feet = new THREE.Vector3();
  private readonly offlineCard: OfflineCard;
  /** While set, the camera looks here instead of at the player (an unlock moment). */
  private pan: { at: THREE.Vector3; left: number } | null = null;
  /** Metals the shredder can find; a new one gets a toast. */
  private unlocked: Set<MetalId>;
  /** Finds announced so far this session, per metal (common ones only for the first few). */
  private readonly finds = new Map<string, number>();
  private dustWait = 0;
  private readonly simEvents: SimEvent[] = [];
  /** Cash earned per station this frame, shown as one floating "+$" each. */
  private readonly sales = new Map<string, number>();
  private readonly move = { x: 0, y: 0 };
  private readonly focus = new THREE.Vector3();
  private lastFrameAt = performance.now();
  /** While paused (the pause menu, or an ad), the simulation stands still; the view keeps drawing. */
  paused = false;
  /**
   * While the main menu is up: the yard runs on behind it (staff, trucks, machines) but the player doesn't
   * move, and the camera drifts slowly over the yard instead of following them.
   */
  menu = false;
  /**
   * The main menu's own stage, drawn instead of the yard while it's set, framed into the room the menu's
   * buttons leave free (CSS pixels).
   */
  menuStage: { update(dt: number): void; render(r: THREE.WebGLRenderer, w: number, h: number, room: { x: number; y: number; w: number; h: number }): void } | null = null;
  menuRoom: () => { x: number; y: number; w: number; h: number } = () => ({ x: 0, y: 0, w: this.width, h: this.height });
  private menuTime = 0;
  private zoom = 1;
  /** What the shadow box was last sized for (fitShadow). */
  private shadowFor = { aspect: 0, distance: 0 };
  private combo = 0;
  /** Pick-ups in the current run (the combo counter shown over the player). */
  private chain = 0;
  private lastPickupAt = -Infinity;
  private lastFullAt = -Infinity;
  private width = 1;
  private height = 1;
  /** Picture quality, stepped down when frames are slow (see quality.ts). */
  private readonly quality: QualityLevel[];
  private readonly budget: FrameBudget;

  constructor(
    private readonly parent: HTMLElement,
    private readonly ctx: GameContext,
    models: Models,
    uiLayer: HTMLElement,
  ) {
    const mobile = isTouchDevice();
    this.quality = qualityLevels(mobile);
    this.budget = new FrameBudget(this.quality.length);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality[0]!.maxDpr));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    // The statue is shown only as far up as it's built (endgame.ts MonumentView).
    this.renderer.localClippingEnabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    parent.append(this.renderer.domElement);
    this.labels = new Labels(uiLayer);
    this.setUpLights(mobile);

    const { sim } = ctx;
    this.ground = new Ground(sim.grid, models, sim.stations);
    this.ground.update(sim.state);
    this.scene.add(this.ground.root);
    this.player = new Character(models, 'player');
    this.staff = new StaffView(this.scene, models, this.labels);
    const dump = sim.stations.find((s) => s.kind === 'dump');
    if (!dump || dump.kind !== 'dump') throw new Error('The yard has no dump site');
    const field = new FieldView(this.scene, models, this.labels, dump, (at) => this.nearestWorker(at), this.dust);
    this.reveal = new Reveal(this.scene, this.smoke);
    this.stations = createStationViews(this.scene, models, this.labels, sim.stations, this.smoke, this.reveal);
    this.reveal.update(sim.state, 0);
    this.banner = new Banner(uiLayer);
    this.banner.keepClear(ctx.toasts.root);
    this.moveHint = new MoveHint(uiLayer, ctx.settings, ctx.sim.state.earned > 0);
    this.offlineCard = new OfflineCard(uiLayer);
    const hint = new HintArrow(sim.stations, () => ctx.settings.value.hints, () => !this.menu, uiLayer, () => ({ width: this.width, height: this.height }));
    this.views.push(field, this.staff, ...this.stations.views, hint);
    this.scene.add(this.player.root, this.charge.root, hint.root, this.dust.root, this.smoke.root, this.flyers.root, this.sparkle.root, this.rings.root);
    this.recipeCard = new RecipeCard(uiLayer, sim, () => ctx.sfx.play('upgrade'));
    this.stockCard = new StockCard(uiLayer, sim);
    this.unlocked = new Set(unlockedMetals(sim.state));

    window.addEventListener('resize', () => this.resize());
    parent.addEventListener('contextmenu', (e) => e.preventDefault());
    this.resize();
    const p = sim.state.player;
    this.focus.set(p.x, 0, p.y - VIEW.leadTiles);
  }

  start(): void {
    // Compile every shader now (the hidden stack and flyer meshes too), rather than on the frame a new
    // kind of item first shows up, which stalled big pick-ups.
    this.renderer.compile(this.scene, this.camera);
    this.lastFrameAt = performance.now();
    this.renderer.setAnimationLoop((time) => this.frame(time));
    setTimeout(drawItemIcons, 300);
  }

  private setUpLights(mobile: boolean): void {
    // A soft studio environment: shiny metals reflect it; matte things just pick up a little fill.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    pmrem.dispose();
    const sky = 0xbfe3ff;
    this.scene.background = new THREE.Color(sky);
    this.scene.fog = new THREE.Fog(sky, 35, 70);
    this.scene.add(new THREE.HemisphereLight(0xdff0ff, 0x7a6a50, 1.25));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(this.quality[0]!.shadowMap);
    const sc = this.sun.shadow.camera;
    // Sized to the view each time the screen changes shape (fitShadow); this is only the first guess.
    sc.left = -22;
    sc.right = 22;
    sc.top = 22;
    sc.bottom = -22;
    sc.near = 1;
    sc.far = 70;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);
  }

  private frame(time: number): void {
    const now = performance.now();
    const elapsed = Math.min(now - this.lastFrameAt, 250);
    this.lastFrameAt = now;
    if (this.budget.sample(elapsed)) this.lowerQuality();
    const dt = elapsed / 1000;
    const { sim, input, hud } = this.ctx;

    // The camera looks north, so screen directions are grid directions.
    if (!this.paused) {
      if (this.menu) this.move.x = this.move.y = 0;
      else input.readMove(this.move);
      sim.setMoveInput(this.move.x, this.move.y);
      sim.advance(elapsed);
    }

    this.sales.clear();
    for (const event of sim.drainEvents(this.simEvents)) this.react(event, time);
    for (const [station, value] of this.sales) this.showSale(station, value);
    if (this.chain > 0 && time - this.lastPickupAt > COMBO_WINDOW_MS) {
      if (this.chain >= COMBO_CHIME) this.ctx.sfx.play('combo');
      this.chain = 0;
    }
    hud.update(sim.state);

    const { state, prevPlayer, alpha } = sim;
    const px = prevPlayer.x + (state.player.x - prevPlayer.x) * alpha;
    const py = prevPlayer.y + (state.player.y - prevPlayer.y) * alpha;
    this.player.update(dt, px, py, state.player.stack);
    this.kickUpDust(dt, px, py);
    this.follow(px, py, dt);
    for (const view of this.views) view.update(sim, dt, time, this.camera);
    this.dust.update(dt);
    this.smoke.update(dt);
    this.sparkle.update(dt);
    this.rings.update(dt);
    this.flyers.update(dt);
    this.recipeCard.update();
    this.stockCard.update();
    this.announceUnlocks();
    const revealed = this.reveal.update(state, dt);
    this.ground.update(state);
    if (revealed.length > 0) {
      // Look at the biggest thing that just opened, for a moment.
      const main = revealed.reduce((a, b) => (b.rect.w * b.rect.h > a.rect.w * a.rect.h ? b : a));
      this.pan = { at: centre(main.rect), left: PAN_S };
    }
    // Over the head, facing the camera.
    this.charge.set(sim.padCharge);
    this.charge.root.position.set(px, 2.2, py);
    this.charge.face(this.camera);

    this.feet.set(px, 0, py).project(this.camera);
    this.moveHint.update(
      state.player,
      { x: (this.feet.x * 0.5 + 0.5) * this.width, y: (-this.feet.y * 0.5 + 0.5) * this.height },
      !!this.menu || this.paused || !!this.menuStage,
    );

    this.labels.player.copy(this.player.root.position);
    this.labels.playerShown = !this.menu;
    this.labels.update(this.camera, this.width, this.height, dt);
    if (this.menuStage) {
      this.menuStage.update(dt);
      this.menuStage.render(this.renderer, this.width, this.height, this.menuRoom());
    } else this.renderer.render(this.scene, this.camera);
  }

  /** One step down in resolution and shadow detail (last, no shadows), after a few seconds of slow frames. */
  private lowerQuality(): void {
    const level = this.quality[this.budget.level]!;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, level.maxDpr));
    this.renderer.setSize(this.width, this.height);
    if (this.sun.shadow.mapSize.x !== level.shadowMap) {
      this.sun.shadow.mapSize.setScalar(level.shadowMap);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    // Switching the light (not the renderer) off makes three.js rebuild the shaders without the shadow pass.
    if (this.sun.castShadow !== level.shadows) this.sun.castShadow = level.shadows;
    if (import.meta.env.DEV) console.info('Quality lowered to level', this.budget.level, level);
  }

  private follow(x: number, z: number, dt: number): void {
    if (this.menu) {
      // A slow sweep across the middle of the yard, shredders to the loading dock and back.
      this.menuTime += dt;
      const grid = this.ctx.sim.grid;
      x = grid.width * (0.5 + 0.16 * Math.sin(this.menuTime * 0.12));
      z = grid.height * 0.5 + 1.5 * Math.sin(this.menuTime * 0.09);
    }
    if (this.pan) {
      this.pan.left -= dt;
      if (this.pan.left <= 0) this.pan = null;
      else {
        x = this.pan.at.x;
        z = this.pan.at.z + VIEW.leadTiles;
      }
    }
    const k = 1 - Math.exp(-(this.pan ? PAN_RATE : this.menu ? MENU_RATE : VIEW.cameraFollowRate) * dt);
    this.focus.x += (x - this.focus.x) * k;
    // Look a little ahead (north) of the player, so they sit below centre, clear of the HUD.
    this.focus.z += (z - VIEW.leadTiles - this.focus.z) * k;
    const pitch = THREE.MathUtils.degToRad(VIEW.pitchDeg);
    const d = this.cameraDistance() * this.zoom;
    this.camera.position.set(this.focus.x, Math.sin(pitch) * d, this.focus.z + Math.cos(pitch) * d);
    this.camera.lookAt(this.focus);
    // The menu shows more of the yard; leaving it eases back in.
    this.zoom += ((this.menu ? MENU_ZOOM : 1) - this.zoom) * (1 - Math.exp(-2.5 * dt));
    // The sun's shadow box follows the camera, so shadows stay sharp wherever the player goes.
    this.sun.position.set(this.focus.x + SUN_OFFSET.x, SUN_OFFSET.y, this.focus.z + SUN_OFFSET.z);
    this.sun.target.position.copy(this.focus);
    this.fitShadow(d);
  }

  /**
   * Sizes the sun's shadow box to the ground the camera sees (and anything up to wall height on it), seen
   * from the sun. Whatever throws a shadow onto visible ground lines up with it from the sun, so nothing on
   * screen loses its shadow, while the shadow pass skips the much larger area around it and the shadow
   * map's pixels all go where they show. Recomputed only when the screen shape or zoom changes.
   */
  private fitShadow(distance: number): void {
    const aspect = this.camera.aspect;
    if (Math.abs(aspect - this.shadowFor.aspect) < 1e-3 && Math.abs(distance - this.shadowFor.distance) < 0.05) return;
    this.shadowFor = { aspect, distance };
    // The view, relative to the point the camera looks at.
    const pitch = THREE.MathUtils.degToRad(VIEW.pitchDeg);
    const view = this.camera.clone();
    view.position.set(0, Math.sin(pitch) * distance, Math.cos(pitch) * distance);
    view.lookAt(0, 0, 0);
    view.updateMatrixWorld(true);
    // The sun's camera, likewise.
    const sun = new THREE.OrthographicCamera();
    sun.position.set(SUN_OFFSET.x, SUN_OFFSET.y, SUN_OFFSET.z);
    sun.lookAt(0, 0, 0);
    sun.updateMatrixWorld(true);
    const toSun = sun.matrixWorldInverse;
    const box = new THREE.Box3();
    const ray = new THREE.Ray();
    const hit = new THREE.Vector3();
    for (const [nx, ny] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      ray.origin.copy(view.position);
      ray.direction.set(nx, ny, 0.5).unproject(view).sub(view.position).normalize();
      for (const height of [0, SHADOW_FIT.height]) {
        if (ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -height), hit)) box.expandByPoint(hit.applyMatrix4(toSun));
      }
    }
    if (box.isEmpty()) return;
    const sc = this.sun.shadow.camera;
    sc.left = box.min.x - SHADOW_FIT.margin;
    sc.right = box.max.x + SHADOW_FIT.margin;
    sc.bottom = box.min.y - SHADOW_FIT.margin;
    sc.top = box.max.y + SHADOW_FIT.margin;
    sc.updateProjectionMatrix();
  }

  /**
   * Far enough that about VIEW.visibleArea tiles of ground show. Keeping the area rather than the width
   * fixed gives tiles a similar size on screen in landscape and portrait alike.
   */
  private cameraDistance(): number {
    const tanV = Math.tan(THREE.MathUtils.degToRad(VIEW.fov) / 2);
    const tanH = tanV * this.camera.aspect;
    // Visible ground ≈ (2·d·tanH) × (2·d·tanV / sin(pitch)).
    return Math.sqrt((VIEW.visibleArea * Math.sin(THREE.MathUtils.degToRad(VIEW.pitchDeg))) / (4 * tanH * tanV));
  }

  private resize(): void {
    this.width = Math.max(1, this.parent.clientWidth);
    this.height = Math.max(1, this.parent.clientHeight);
    this.renderer.setSize(this.width, this.height);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }

  /** The welcome-back banner with what the employees earned while the player was away. */
  /**
   * The welcome-back summary. Where rewarded videos are on offer (`double` given), a card offers to
   * double it with one, beside a plain Collect button; elsewhere a banner.
   */
  showOffline(result: OfflineResult, double?: () => Promise<boolean>): void {
    const mins = Math.round(result.awaySeconds / 60);
    const away = mins >= 60 ? t('offline.hours', { h: Math.floor(mins / 60), m: mins % 60 }) : t('offline.minutes', { m: Math.max(1, mins) });
    const capped = result.awaySeconds > result.seconds ? ` ${t('offline.capped')}` : '';
    const amount = `+${money(result.amount)}`;
    if (double) {
      this.offlineCard.show(`${t('offline.body', { away })}${capped}`, amount, async () => {
        // No video (none to show, or it was cut short): no reward, and a word why.
        if (!(await double())) {
          this.ctx.toasts.show(t('offline.noVideo'), 'warn');
          return;
        }
        this.ctx.sim.grantBonus(result.amount, OFFLINE.xpShare);
        this.ctx.toasts.show(t('offline.doubled', { amount: cash(result.amount) }), 'good');
        this.labels.coinBurst(this.player.root.position.clone().setY(1.5), this.camera, this.width, this.height, result.amount);
        this.ctx.sfx.play('cash');
      });
    } else {
      this.banner.show(t('offline.title'), `${t('offline.body', { away })}${capped}`, amount, 4500);
    }
    this.labels.coinBurst(this.player.root.position.clone().setY(1.5), this.camera, this.width, this.height, result.amount);
    this.ctx.sfx.play('objective');
  }

  /** A toast for each metal the shredder has just become able to find. */
  private announceUnlocks(): void {
    const now = unlockedMetals(this.ctx.sim.state);
    for (const metal of now) {
      if (this.unlocked.has(metal)) continue;
      this.unlocked.add(metal);
      this.ctx.toasts.show(t('toast.metalUnlocked', { item: itemName(metal) }), 'good');
    }
  }

  /** Little puffs at the player's feet while running. */
  private kickUpDust(dt: number, x: number, z: number): void {
    this.dustWait -= dt;
    if (this.player.speed < 3 || this.dustWait > 0) return;
    this.dustWait = 0.14;
    this.dust.add(new THREE.Vector3(x + (Math.random() - 0.5) * 0.3, 0.05, z + 0.15), 0.22, 0.4, 0.2);
  }

  /** A worker by place name ('player' or 'staff-<id>'), if that's what the place is. */
  private worker(place: string): ReturnType<StaffView['byId']> {
    if (place === PLAYER_PLACE) return this.player;
    const m = /^staff-(\d+)$/.exec(place);
    return m ? this.staff.byId(this.ctx.sim, Number(m[1])) : undefined;
  }

  /**
   * Where an item moving from or to `place` appears to go: a worker's stack, a machine's mouth or
   * pallet, a bin, a truck's back. Undefined for places that animate items themselves (the dump site).
   */
  private placePoint(place: string, incoming: boolean): Target | undefined {
    const who = this.worker(place);
    if (who) return who;
    const { shredders, bins, bays, factory, dock, monument } = this.stations;
    if (dock && place === 'contract-dock') return dock.loadPoint;
    if (monument && place === 'monument') return monument.deliverPoint;
    const shredder = shredders.get(place);
    if (shredder) return incoming ? shredder.inputPoint : shredder.outputPoint;
    const bin = bins.get(place);
    if (bin) return bin.point;
    const bay = bays.get(place);
    if (bay) return bay.loadPoint;
    if (factory) return incoming ? factory.machinePoint(place) : factory.outputPoint(place);
    return undefined;
  }

  /** Shows an item moving between two places as a flying item; the receiving worker squashes. */
  private showMove(item: (typeof ITEM_IDS)[number], from: string, to: string): void {
    const start = this.placePoint(from, false);
    const end = this.placePoint(to, true);
    const target = this.worker(to);
    // Scrap from the dump site bounces the stack when it lands (FieldView), not as it leaves the ground.
    if (target && from !== 'dump') target.squash();
    if (!start || !end) return;
    const at = start instanceof THREE.Vector3 ? start : start.stackTop(new THREE.Vector3());
    this.flyers.launch(item, at, end);
  }

  /** The worker (player or employee) nearest a point: where a collected piece flies to. */
  private nearestWorker(at: THREE.Vector3): Character {
    let best = this.player;
    let bestD = best.root.position.distanceToSquared(at);
    for (const c of this.staff.characters) {
      const d = c.root.position.distanceToSquared(at);
      if (d < bestD) {
        best = c;
        bestD = d;
      }
    }
    return best;
  }

  /** Dresses the statue (endgame.ts) in the player's look. */
  setStatueLook(look: Look): void {
    this.stations.monument?.setLook(look);
  }

  /** Turns simulation events into feedback: sounds, toasts and floating cash. */
  private react(event: SimEvent, timeMs: number): void {
    const { sfx, toasts, sim, settings } = this.ctx;
    switch (event.type) {
      case 'itemMoved':
        // Pick-ups from the dump site have their own pop (see 'pickedUp').
        if (event.to === 'player' && event.from !== 'dump') sfx.play('pickup');
        else if (event.from === 'player') sfx.play('drop');
        this.showMove(event.item, event.from, event.to);
        break;
      case 'pickedUp': {
        // Quick pick-ups in a row climb in pitch, so sweeping a cluster sings.
        const chained = timeMs - this.lastPickupAt < COMBO_WINDOW_MS;
        this.combo = chained ? Math.min(this.combo + 1, 12) : 0;
        this.chain = chained ? this.chain + 1 : 1;
        this.lastPickupAt = timeMs;
        sfx.play('pop', 1 + this.combo * 0.06);
        if (settings.value.sound && canBuzz()) navigator.vibrate(event.units > 1 ? 18 : 8);
        // A puff of dust and a glint where it lay.
        const at = new THREE.Vector3(event.x, 0.1, event.y);
        this.dust.burst(at, event.units > 1 ? 6 : 3, event.units > 1 ? 0.35 : 0.22);
        this.sparkle.burst(at.setY(0.3), 2, 0.12);
        if (event.units > 1) this.labels.floating(`+${event.units}`, new THREE.Vector3(event.x, 1.2, event.y), 'white');
        if (this.chain >= 2) {
          const player = this.ctx.sim.state.player;
          this.labels.floating(`×${this.chain}`, new THREE.Vector3(player.x, 2.6, player.y), `combo combo-${Math.min(this.chain, 10)}`);
        }
        break;
      }
      case 'carryFull':
        if (timeMs - this.lastFullAt > FULL_GAP_MS) {
          this.lastFullAt = timeMs;
          const player = this.ctx.sim.state.player;
          this.labels.floating(t('carry.full'), new THREE.Vector3(player.x, 2.6, player.y), 'full');
          sfx.play('full');
        }
        break;
      case 'dropped':
        sfx.play('drop');
        break;
      case 'found': {
        // A rare find sparkles over the tray; the first few of each common metal, and every titanium,
        // gold or platinum, get a toast.
        const shredder = this.stations.shredders.get(event.station);
        if (shredder) this.sparkle.burst(shredder.outputPoint, 6, 0.3);
        const seen = (this.finds.get(event.item) ?? 0) + 1;
        this.finds.set(event.item, seen);
        // The first two of each metal get a toast (a rare one the fanfare too); after that a rare find
        // only sparkles and pops, as late on they come every few seconds.
        const rare = event.item === 'titanium' || event.item === 'gold' || event.item === 'platinum';
        if (seen <= 2) toasts.show(t('toast.found', { item: itemName(event.item) }), rare ? 'good' : 'info');
        if (rare && seen <= 2) sfx.play('objective');
        else if (rare && this.near(event.station)) sfx.play('pop');
        break;
      }
      case 'recipesOpen':
        this.recipeCard.show(event.station);
        sfx.play('pickup');
        break;
      case 'stockOpen':
        this.stockCard.show(event.station);
        sfx.play('pickup');
        break;
      case 'processed': {
        if (this.near(event.station)) sfx.play('chunk');
        const shredder = this.stations.shredders.get(event.station);
        if (shredder) this.dust.add(shredder.inputPoint, 0.5, 0.5, 0.4);
        else {
          // A product rolls out of the line onto its pallet.
          const from = this.stations.factory?.machinePoint(event.station);
          const to = this.stations.factory?.outputPoint(event.station);
          if (from && to) this.flyers.launch(event.item, from, to);
        }
        break;
      }
      case 'storageFull':
        this.stations.bins.get(event.station)?.flash();
        toasts.show(t('toast.storageFull', { item: itemName(event.item) }), 'warn');
        sfx.play('warn');
        break;
      case 'sold':
        this.sales.set(event.station, (this.sales.get(event.station) ?? 0) + event.value);
        if (!event.staff || this.near(event.station)) sfx.play('cash');
        break;
      case 'needCash':
        toasts.show(t('toast.needCash', { amount: cash(event.amount) }), 'warn');
        sfx.play('warn');
        break;
      case 'upgraded': {
        toasts.show(t('toast.upgraded', { name: upgradeName(event.upgrade), level: event.level }), 'good');
        sfx.play('upgrade');
        const pad = sim.stations.find((s) => s.kind === 'cashPad' && s.upgrade === event.upgrade);
        if (pad) this.purchasePop(pad.rect, upgradeCost(event.upgrade, event.level - 1));
        break;
      }
      case 'objectiveDone':
        // The last step of the factory tutorial: from here the objectives are the yard's longer goals.
        if (event.objective === 'makeProducts') this.banner.show(t('banner.tutorialDone'), t('banner.tutorialDoneBody'), `+${money(event.reward)}`, 4200);
        else toasts.show(t('toast.objectiveDone', { reward: cash(event.reward) }), 'good');
        this.labels.coinBurst(this.player.root.position.clone().setY(1.5), this.camera, this.width, this.height, event.reward);
        sfx.play('objective');
        break;
      case 'built': {
        const line = sim.factoryLine(event.station);
        if (line) toasts.show(t('toast.built', { name: lineName(sim, line.id) }), 'good');
        else toasts.show(t('toast.built', { name: t('shredder.build') }), 'good');
        sfx.play('upgrade');
        for (const s of sim.stations) {
          if (s.kind === 'factory' && line && s.lines.some((l) => l.id === line.id)) this.purchasePop(s.zones.build, line.buildCost);
          if (s.kind === 'processor' && s.id === event.station && s.build && s.zones.build) this.purchasePop(s.zones.build, s.build.cost);
        }
        break;
      }
      case 'locked':
        if (event.level) toasts.show(t('toast.locked', { level: event.level }), 'warn');
        else if (event.line) {
          const line = sim.factoryLine(event.line);
          toasts.show(t('locked.line', { name: line ? lineName(sim, line.id) : event.line }), 'warn');
        }
        sfx.play('warn');
        break;
      case 'levelUp':
        this.banner.show(
          t('toast.levelUp', { level: event.level }),
          t(`unlock.${event.level}` as StringKey),
          event.chest > 0 ? t('banner.chest', { amount: cash(event.chest) }) : '',
        );
        if (HAPPY_LEVELS.has(event.level)) this.ctx.platform.happytime();
        this.ctx.platform.progress(gameProgress(event.level));
        if (event.chest > 0) {
          this.labels.coinBurst(this.player.root.position.clone().setY(1.5), this.camera, this.width, this.height, event.chest);
        }
        sfx.play('objective');
        break;
      case 'hired': {
        toasts.show(t('toast.hired', { count: event.count }), 'good');
        sfx.play('upgrade');
        const hut = sim.stations.find((s) => s.kind === 'staffHut');
        if (hut?.kind === 'staffHut') this.purchasePop(hut.zones.hire, STAFF.costs[event.count - 1] ?? 0);
        break;
      }
      case 'orderArrived':
        // Once staff run the factory, a new order is theirs to see to: no toast, and the horn only nearby.
        if (!this.factoryStaffed()) toasts.show(t('toast.orderArrived', { want: event.want, item: itemName(event.item) }), 'info');
        if (!this.factoryStaffed() || this.near(event.bay)) sfx.play('horn');
        break;
      case 'orderFilled': {
        // The player's own delivery gets the toast and fanfare; one the staff finish, the coins only.
        if (!event.staff) {
          toasts.show(t('toast.orderFilled', { value: cash(event.value) }), 'good');
          sfx.play('upgrade');
        } else if (this.near(event.bay)) sfx.play('cash');
        const bay = sim.stations.find((s) => s.id === event.bay);
        if (bay) {
          this.labels.floating(`+${money(event.value)}`, centre(bay.rect, 2.4));
          this.labels.coinBurst(centre(bay.rect, 1.5), this.camera, this.width, this.height, event.value);
        }
        break;
      }
      case 'orderExpired': {
        if (event.value <= 0) {
          toasts.show(t('toast.orderExpired'), 'warn');
          break;
        }
        if (!this.factoryStaffed()) toasts.show(t('toast.orderPartial', { have: event.have, want: event.want, value: cash(event.value) }), 'info');
        if (this.near(event.bay)) sfx.play('cash');
        const bay = sim.stations.find((s) => s.id === event.bay);
        if (bay) this.labels.floating(`+${money(event.value)}`, centre(bay.rect, 2.4));
        break;
      }
      case 'truckArriving':
        sfx.play('horn');
        break;
      case 'contractArrived':
        toasts.show(t('toast.contractArrived'), 'info');
        sfx.play('horn');
        break;
      case 'contractDone': {
        toasts.show(t('toast.contractDone', { value: cash(event.value) }), 'good');
        sfx.play('objective');
        const dock = sim.stations.find((s) => s.kind === 'dock');
        if (dock) {
          this.labels.floating(`+${money(event.value)}`, centre(dock.rect, 2.4));
          this.labels.coinBurst(centre(dock.rect, 1.5), this.camera, this.width, this.height, event.value);
        }
        if (event.reward !== undefined) {
          const reward = LOOK_REWARDS[event.reward];
          if (reward) {
            this.banner.show(t('toast.lookUnlocked', { name: lookRewardName(reward) }), '', '');
            this.ctx.platform.happytime();
          }
        }
        break;
      }
      case 'contractExpired':
        if (event.value > 0) toasts.show(t('toast.contractExpired', { value: cash(event.value) }), 'info');
        break;
      case 'wreckArrived':
        toasts.show(t('toast.wreck'), 'good');
        this.sparkle.burst(new THREE.Vector3(event.x, 0.4, event.y), 14, 0.6);
        break;
      case 'jackpot': {
        toasts.show(t('toast.jackpot'), 'good');
        sfx.play('objective');
        const shredder = sim.stations.find((s) => s.id === event.station);
        if (shredder) this.sparkle.burst(centre(shredder.rect, 1.2), 24, 1);
        break;
      }
      case 'monumentBuilt': {
        const bonus = Math.round(MONUMENT.priceBonusPerStage * event.stage * 100);
        this.banner.show(t('toast.statue', { stage: event.stage, bonus }), '', '');
        this.ctx.platform.happytime();
        sfx.play('objective');
        const plot = sim.stations.find((s) => s.kind === 'monument');
        if (plot) {
          this.sparkle.burst(centre(plot.rect, 2), 30, 1.5);
          this.dust.burst(centre(plot.rect, 0.2), 12, 1);
        }
        break;
      }
      case 'truckWaiting':
        toasts.show(t('toast.yardFull'), 'warn');
        break;
      default:
        break;
    }
  }

  /**
   * A purchase lands: a ring spreads across the pad, sparkles and dust pop off it and the price floats up,
   * so buying (which now takes the whole price at once) has a moment of its own.
   */
  private purchasePop(rect: Rect, cost: number): void {
    const at = centre(rect, 0.1);
    this.rings.burst(at, Math.max(rect.w, rect.h) * 1.4 + 0.6);
    this.sparkle.burst(at.clone().setY(0.4), 8, 0.16);
    this.dust.burst(at, 5, 0.3);
    if (cost > 0) this.labels.floating(`−${money(cost)}`, centre(rect, 1.4), 'spend');
  }

  /**
   * Whether a station is near the player, so its routine sounds are worth hearing: within about a screen's
   * half-width. Factory lines count as the factory.
   */
  private near(station: string, range = NEAR_TILES): boolean {
    const id = station.startsWith('line-') ? 'factory' : station;
    const def = this.ctx.sim.stations.find((s) => s.id === id);
    if (!def) return true;
    const { x, y } = this.ctx.sim.state.player;
    const dx = Math.max(def.rect.x - x, 0, x - (def.rect.x + def.rect.w));
    const dy = Math.max(def.rect.y - y, 0, y - (def.rect.y + def.rect.h));
    return Math.hypot(dx, dy) <= range;
  }

  /** Whether an employee covers the factory, so truck orders are theirs and need no toasts. */
  private factoryStaffed(): boolean {
    const state = this.ctx.sim.state;
    return state.employees.length > 1 && state.employees.some((e) => staffAreas(state, e).includes('factory'));
  }

  private showSale(station: string, value: number): void {
    const def = this.ctx.sim.stations.find((s) => s.id === station);
    if (!def) return;
    const at = def.kind === 'dealer' ? def.zones.sell : def.rect;
    this.labels.floating(`+${money(value)}`, centre(at, 1.4));
    this.labels.coinBurst(centre(at, 0.5), this.camera, this.width, this.height, value);
  }
}

/**
 * Whether a pick-up may buzz the phone: a touch screen that supports it, once the player has tapped (browsers
 * refuse, noisily, before that).
 */
function canBuzz(): boolean {
  return (
    typeof navigator.vibrate === 'function' &&
    isTouchDevice() &&
    (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive === true
  );
}

/** A contract reward's name, for the banner. */
function lookRewardName(reward: LookReward): string {
  switch (reward.part) {
    case 'hatColor':
      return t('look.goldHat');
    case 'shirt':
      return t('look.goldShirt');
    case 'glasses':
      return t(`glasses.${reward.value}` as StringKey);
    case 'hat':
      return t(`hat.${reward.value}` as StringKey);
  }
}

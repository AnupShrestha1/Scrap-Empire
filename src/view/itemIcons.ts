// Small pictures of every item, drawn once from the same 3D models the yard uses, for the cards' swatches
// and the trucks' order bubbles. They go in as one stylesheet (`.item-pic[data-item=…]`), so pictures
// already on screen and ones made later all show them; until then, or if drawing fails, each shows the
// item's colour.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ITEM_IDS, type ItemId } from '../data/items';
import { ITEM_COLORS, itemGeometry, itemMaterial, mat } from './props';

/** Pixel size of each picture (shown at about a third of that, so it stays sharp on dense screens). */
const SIZE = 96;
/** Where the camera looks from: above and in front, a little to the right, like the yard's camera. */
const VIEW_DIR = new THREE.Vector3(0.55, 0.85, 1).normalize();
/** An ink outline around each picture, like the rest of the UI, so pale items still stand out on white. */
const OUTLINE = '#1d2238';
const OUTLINE_PX = 3;
const OUTLINE_OFFSETS = Array.from({ length: 12 }, (_, i) => {
  const a = (i / 12) * Math.PI * 2;
  return [Math.cos(a) * OUTLINE_PX, Math.sin(a) * OUTLINE_PX] as const;
});

/** Marks `el` as a picture of `item`: its colour now, its drawn picture once there is one. */
export function showItem(el: HTMLElement, item: ItemId): void {
  if (el.dataset.item === item) return;
  el.dataset.item = item;
  el.style.setProperty('--item', `#${ITEM_COLORS[item].toString(16).padStart(6, '0')}`);
}

/**
 * Draws every item with a small throwaway renderer (with a see-through background, which the game's own
 * canvas doesn't have) lit like the yard, and adds the pictures to the page.
 */
export function drawItemIcons(): void {
  let renderer: THREE.WebGLRenderer | undefined;
  try {
    const canvas = document.createElement('canvas');
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(SIZE, SIZE, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    scene.environment = env;
    scene.environmentIntensity = 0.45;
    scene.add(new THREE.HemisphereLight(0xdff0ff, 0x7a6a50, 1.25));
    const sun = new THREE.DirectionalLight(0xfff1d8, 2.6);
    sun.position.set(-3, 6, 4);
    scene.add(sun);
    const camera = new THREE.PerspectiveCamera(26, 1, 0.05, 20);
    // A little room around the item for its outline.
    const fit = 1.08 / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2));

    const out = document.createElement('canvas');
    out.width = out.height = SIZE;
    const ctx = out.getContext('2d');
    const shape = document.createElement('canvas');
    shape.width = shape.height = SIZE;
    const shapeCtx = shape.getContext('2d');
    if (!ctx || !shapeCtx) return;
    const rules: string[] = [];
    const sphere = new THREE.Sphere();
    for (const item of ITEM_IDS) {
      const mesh = iconModel(item);
      scene.add(mesh);
      new THREE.Box3().setFromObject(mesh).getBoundingSphere(sphere);
      camera.position.copy(sphere.center).addScaledVector(VIEW_DIR, sphere.radius * fit);
      camera.lookAt(sphere.center);
      renderer.render(scene, camera);
      // The item's shape in ink, stamped around it, then the item on top.
      shapeCtx.globalCompositeOperation = 'copy';
      shapeCtx.drawImage(canvas, 0, 0);
      shapeCtx.globalCompositeOperation = 'source-in';
      shapeCtx.fillStyle = OUTLINE;
      shapeCtx.fillRect(0, 0, SIZE, SIZE);
      ctx.clearRect(0, 0, SIZE, SIZE);
      for (const [dx, dy] of OUTLINE_OFFSETS) ctx.drawImage(shape, dx, dy);
      ctx.drawImage(canvas, 0, 0);
      rules.push(`.item-pic[data-item="${item}"] { background-image: url(${out.toDataURL('image/png')}); }`);
      scene.remove(mesh);
      mesh.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      });
    }
    env.dispose();

    const style = document.createElement('style');
    style.id = 'item-pics';
    style.textContent = rules.join('\n');
    document.head.append(style);
    document.documentElement.classList.add('item-pics');
  } catch (err) {
    console.warn('Item pictures were not drawn; showing colours instead', err);
  } finally {
    renderer?.dispose();
    renderer?.forceContextLoss();
  }
}

/**
 * What a picture shows: the item as it's carried, except scrap, whose carried box says little on its own,
 * so it's a heap of junk like the dump site's pieces. Copies throughout, so the game's own geometry and
 * materials keep no ties to the short-lived renderer.
 */
function iconModel(item: ItemId): THREE.Object3D {
  if (item !== 'scrap') return new THREE.Mesh(itemGeometry(item).clone(), itemMaterial(item).clone());
  const heap = new THREE.Group();
  const box = new THREE.Mesh(itemGeometry('scrap').clone(), itemMaterial('scrap').clone());
  box.rotation.y = 0.5;
  const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.08, 6), mat(0x8e96a3).clone());
  nut.position.set(0.2, 0.06, 0.16);
  const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.085, 10), mat(0x3a3f4c).clone());
  hole.position.copy(nut.position);
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.42, 8), mat(0x7d8794).clone());
  pipe.rotation.set(0, 0.9, Math.PI / 2);
  pipe.position.set(-0.08, 0.2, 0.2);
  const tyre = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.05, 6, 12), mat(0x2f3138).clone());
  tyre.rotation.x = -Math.PI / 2.4;
  tyre.position.set(-0.22, 0.08, -0.05);
  return heap.add(box, nut, hole, pipe, tyre);
}

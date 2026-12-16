// Hats and glasses for the player, built in code (the hats after Cannon Catch Brainrot's, plus a hard hat
// for the yard). Each is made for a head 0.6 wide facing +z: a hat sits with its base at the origin (the top of
// the head), glasses with their lenses at the origin (the middle of the face, between the eyes). Character
// scales them to its own head.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { GlassesId, HatId } from '../data/looks';

export interface Accessory {
  readonly group: THREE.Group;
  /** A part that spins (the propeller), or null. */
  readonly spinner: THREE.Object3D | null;
}

const std = (color: number, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const rounded = (w: number, h: number, d: number, r = 0.07) => new RoundedBoxGeometry(w, h, d, 2, r);

/** A hat in `color` (the crown's jewels take it; the top hat's band). */
export function makeHat(hat: HatId, color: number): Accessory {
  const group = new THREE.Group();
  let spinner: THREE.Object3D | null = null;
  const m = std(color, 0.55);
  const dark = std(0x24263a, 0.7);
  const white = std(0xffffff, 0.8);
  const gold = std(0xffc84a, 0.3, 0.8);
  const put = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  switch (hat) {
    case 'hardhat': {
      const shell = put(new THREE.SphereGeometry(0.36, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), std(color, 0.35), 0, -0.06, 0);
      shell.scale.set(1, 0.82, 1.05);
      // The brim all round, wider at the front, and a ridge over the top.
      const brim = put(new THREE.CylinderGeometry(0.44, 0.44, 0.035, 32), std(color, 0.35), 0, -0.06, 0.04);
      brim.scale.z = 1.05;
      const ridge = put(rounded(0.09, 0.06, 0.62, 0.025), std(color, 0.35), 0, 0.22, 0);
      ridge.position.y = 0.2;
      break;
    }
    case 'cap':
      put(rounded(0.64, 0.22, 0.64, 0.08), m, 0, 0.03, 0);
      put(rounded(0.52, 0.05, 0.32, 0.02), m, 0, -0.06, 0.42);
      break;
    case 'beanie':
    case 'propeller': {
      const dome = put(new THREE.SphereGeometry(0.36, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), m, 0, -0.04, 0);
      dome.scale.y = 0.85;
      put(new THREE.TorusGeometry(0.34, 0.06, 8, 28).rotateX(Math.PI / 2), hat === 'beanie' ? white : dark, 0, -0.02, 0);
      if (hat === 'beanie') {
        put(new THREE.SphereGeometry(0.1, 14, 10), white, 0, 0.3, 0);
        break;
      }
      put(new THREE.CylinderGeometry(0.025, 0.025, 0.18, 8), dark, 0, 0.32, 0);
      const prop = new THREE.Group();
      prop.position.y = 0.41;
      const blades: [number, number][] = [
        [0xff4d5e, 0],
        [0x3fb6ff, Math.PI / 2],
        [0xffd23f, Math.PI],
        [0x3ccf5a, Math.PI * 1.5],
      ];
      for (const [c, a] of blades) {
        const blade = new THREE.Mesh(rounded(0.3, 0.03, 0.1, 0.012), std(c));
        blade.position.set(Math.cos(a) * 0.16, 0, Math.sin(a) * 0.16);
        blade.rotation.y = -a;
        prop.add(blade);
      }
      group.add(prop);
      spinner = prop;
      break;
    }
    case 'tophat':
      put(new THREE.CylinderGeometry(0.46, 0.46, 0.05, 32), dark, 0, 0.02, 0);
      put(new THREE.CylinderGeometry(0.28, 0.3, 0.55, 28), dark, 0, 0.31, 0);
      put(new THREE.CylinderGeometry(0.305, 0.305, 0.1, 28), m, 0, 0.1, 0);
      break;
    case 'cowboy': {
      const brim = put(new THREE.CylinderGeometry(0.62, 0.62, 0.05, 32), m, 0, 0.02, 0);
      brim.scale.z = 0.85;
      put(new THREE.CylinderGeometry(0.26, 0.32, 0.32, 24), m, 0, 0.19, 0);
      put(new THREE.CylinderGeometry(0.325, 0.325, 0.07, 24), dark, 0, 0.08, 0);
      break;
    }
    case 'crown': {
      put(new THREE.CylinderGeometry(0.3, 0.3, 0.16, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0xffc84a, roughness: 0.3, metalness: 0.8, side: THREE.DoubleSide }), 0, 0.08, 0);
      const jewel = std(color, 0.2, 0.1);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        put(new THREE.ConeGeometry(0.07, 0.18, 8), gold, Math.cos(a) * 0.28, 0.24, Math.sin(a) * 0.28);
        put(new THREE.SphereGeometry(0.045, 8, 6), jewel, Math.cos(a) * 0.3, 0.09, Math.sin(a) * 0.3);
      }
      break;
    }
    case 'party':
      put(new THREE.ConeGeometry(0.26, 0.6, 24), m, 0, 0.3, 0);
      put(new THREE.TorusGeometry(0.21, 0.04, 8, 20).rotateX(Math.PI / 2), white, 0, 0.12, 0);
      put(new THREE.SphereGeometry(0.08, 12, 8), white, 0, 0.62, 0);
      break;
    case 'laurel': {
      // A victor's wreath: gold leaves round the head in two arcs that don't quite meet at the front.
      const leaf = std(0xffc84a, 0.3, 0.8);
      for (const side of [-1, 1]) {
        for (let i = 0; i < 7; i++) {
          const a = Math.PI / 2 + side * (0.35 + i * 0.36);
          const l = put(new THREE.SphereGeometry(0.075, 8, 6), leaf, Math.cos(a) * 0.33, 0.02 + i * 0.012, Math.sin(a) * 0.33);
          l.scale.set(1.5, 0.45, 0.7);
          l.rotation.y = -a + side * 0.5;
        }
      }
      put(new THREE.TorusGeometry(0.33, 0.018, 6, 32).rotateX(Math.PI / 2), leaf, 0, 0.0, 0);
      break;
    }
    case 'none':
      break;
  }
  return { group, spinner };
}

/** Glasses: lenses at the origin, the arms running back along the sides of the head. */
export function makeGlasses(kind: GlassesId): Accessory {
  const group = new THREE.Group();
  const put = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  const arms = (material: THREE.Material, y = 0.02) => {
    for (const side of [-1, 1]) put(new THREE.BoxGeometry(0.025, 0.025, 0.36), material, side * 0.305, y, -0.17);
  };
  switch (kind) {
    case 'round': {
      const frame = std(0x24263a, 0.4, 0.3);
      const glass = new THREE.MeshStandardMaterial({ color: 0xcfefff, roughness: 0.05, transparent: true, opacity: 0.35 });
      for (const side of [-1, 1]) {
        put(new THREE.TorusGeometry(0.1, 0.02, 8, 24), frame, side * 0.14, 0, 0.02);
        put(new THREE.CircleGeometry(0.1, 24), glass, side * 0.14, 0, 0.015);
        put(new THREE.BoxGeometry(0.07, 0.022, 0.022), frame, side * 0.265, 0.02, 0.01);
      }
      put(new THREE.BoxGeometry(0.08, 0.02, 0.02), frame, 0, 0.03, 0.02);
      arms(frame);
      break;
    }
    case 'shades': {
      const lens = std(0x111320, 0.1, 0.4);
      for (const side of [-1, 1]) put(rounded(0.22, 0.13, 0.035, 0.03), lens, side * 0.135, 0, 0.02);
      put(new THREE.BoxGeometry(0.06, 0.025, 0.025), lens, 0, 0.03, 0.02);
      for (const side of [-1, 1]) put(new THREE.BoxGeometry(0.06, 0.03, 0.025), lens, side * 0.27, 0.03, 0.01);
      arms(lens, 0.03);
      break;
    }
    case 'goggles': {
      // Safety goggles: an orange frame round two big clear lenses, and a strap round the back of the head.
      const frame = std(0xff7a1a, 0.5);
      const glass = new THREE.MeshStandardMaterial({ color: 0xbfe8ff, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.55 });
      for (const side of [-1, 1]) {
        put(new THREE.TorusGeometry(0.09, 0.026, 8, 24), frame, side * 0.135, 0, 0.03);
        put(new THREE.CircleGeometry(0.09, 24), glass, side * 0.135, 0, 0.035);
      }
      put(rounded(0.1, 0.06, 0.05, 0.02), frame, 0, 0, 0.02);
      const strap = put(new THREE.TorusGeometry(1, 0.1, 6, 40).rotateX(Math.PI / 2), std(0x24263a, 0.8), 0, 0, -0.22);
      strap.scale.set(0.315, 0.3, 0.245);
      break;
    }
    case 'monocle': {
      // One gold-rimmed lens over the right eye, on a fine chain.
      const gold = std(0xffc84a, 0.3, 0.8);
      const glass = new THREE.MeshStandardMaterial({ color: 0xcfefff, roughness: 0.05, transparent: true, opacity: 0.35 });
      put(new THREE.TorusGeometry(0.11, 0.022, 8, 24), gold, -0.14, 0, 0.03);
      put(new THREE.CircleGeometry(0.11, 24), glass, -0.14, 0, 0.025);
      const chain = put(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 4), gold, -0.24, -0.2, 0.02);
      chain.rotation.z = 0.35;
      break;
    }
    case 'none':
      break;
  }
  return { group, spinner: null };
}

/** Frees an accessory's geometry and materials. */
export function disposeAccessory(accessory: Accessory): void {
  accessory.group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    (o.material as THREE.Material).dispose();
  });
  accessory.group.removeFromParent();
}

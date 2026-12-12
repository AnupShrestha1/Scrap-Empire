import * as THREE from 'three';
import type { Simulation } from '../sim/simulation';
import type { Rect } from '../sim/stations';
import type { Label } from './labels';

/** Something drawn from simulation state every frame. */
export interface View {
  update(sim: Simulation, dt: number, timeMs: number, camera: THREE.Camera): void;
}

/** The centre of a rectangle of tiles, at height `y`. */
export const centre = (r: Rect, y = 0): THREE.Vector3 => new THREE.Vector3(r.x + r.w / 2, y, r.y + r.h / 2);

/** Two-line pad label: a small name over the price (or why it's locked). */
export function padTitle(label: Label, name: string, price: string, locked: boolean): void {
  const key = `${name}|${price}`;
  if (label.el.dataset.key !== key) {
    label.el.dataset.key = key;
    label.el.innerHTML = '';
    const small = document.createElement('small');
    small.textContent = name;
    label.el.append(small, price);
  }
  label.el.classList.toggle('locked', locked);
}

/**
 * Sets how many instances an instanced mesh draws and sends just those to the GPU. Without the range,
 * three.js re-uploads the whole buffer (every slot, used or not) each time; an empty mesh sends nothing.
 */
export function commitInstances(mesh: THREE.InstancedMesh, count: number): void {
  mesh.count = count;
  // Hidden while empty: three.js still issues a draw call (and a shadow one) for zero instances, and a
  // late yard has dozens of empty ones (every character's stack has a mesh per item type).
  mesh.visible = count > 0;
  if (count === 0) return;
  const matrices = mesh.instanceMatrix;
  matrices.clearUpdateRanges();
  matrices.addUpdateRange(0, count * 16);
  matrices.needsUpdate = true;
}

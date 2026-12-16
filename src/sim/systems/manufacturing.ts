import { LINE_OUTPUT } from '../../data/balance';
import { contractNeeds } from './contracts';
import { monumentNeeds } from './monument';
import { isProduct, type MetalId, type ProductId } from '../../data/items';
import { RECIPES, recipeMetals } from '../../data/recipes';
import { lineBatchTicks, productUnlocked } from '../effective';
import type { SimEvent } from '../events';
import type { BinState, GameState, LineState } from '../state';
import type { BinDef, FactoryDef, LineDef } from '../stations';

export type LineStatus = 'unbuilt' | 'idle' | 'starved' | 'processing' | 'blocked';

/** Batch time for what the line is making, after the line speed upgrade. */
export function batchTicks(factory: FactoryDef, st: LineState, state: GameState): number {
  return lineBatchTicks(factory, st.product, state);
}

/** The bin that stores a metal. */
export function binFor(binDefs: ReadonlyMap<string, BinDef>, metal: MetalId): BinDef | undefined {
  for (const bin of binDefs.values()) if (bin.item === metal) return bin;
  return undefined;
}

/** The first metal the bins can't cover for a batch of `product`, if any. */
export function missingInput(
  product: ProductId,
  binDefs: ReadonlyMap<string, BinDef>,
  bins: Readonly<Record<string, BinState>>,
): MetalId | undefined {
  for (const metal of recipeMetals(product)) {
    const bin = binFor(binDefs, metal);
    if (!bin || bins[bin.id]!.count < RECIPES[product].inputs[metal]!) return metal;
  }
  return undefined;
}

/** The next line slot the factory's build pad sells, in layout order. */
export function nextUnbuiltLine(factory: FactoryDef, state: GameState): LineDef | undefined {
  return factory.lines.find((line) => !state.lines[line.id]?.built);
}

/** Products from an earlier recipe still on the output spot hold the line until they're collected. */
function holdingOldProducts(st: LineState): boolean {
  return st.out > 0 && st.outItem !== null && st.outItem !== st.product;
}

/**
 * One tick of a production line: when idle with room on its output spot, pull a batch of metals straight
 * from the bins; when the batch time is up, the product lands on the output spot to be collected.
 * Returns true if anything changed.
 */
export function stepLine(
  factory: FactoryDef,
  line: LineDef,
  st: LineState,
  binDefs: ReadonlyMap<string, BinDef>,
  state: GameState,
  events: SimEvent[],
): boolean {
  if (!st.built) return false;
  if (st.progress === 0) {
    if (st.out >= LINE_OUTPUT || holdingOldProducts(st)) return false;
    if (missingInput(st.product, binDefs, state.bins)) return false;
    for (const metal of recipeMetals(st.product)) {
      const need = RECIPES[st.product].inputs[metal]!;
      const bin = binFor(binDefs, metal)!;
      state.bins[bin.id]!.count -= need;
      for (let i = 0; i < need; i++) events.push({ type: 'itemMoved', item: metal, from: bin.id, to: line.id });
    }
    st.progress = 1;
    return true;
  }
  st.progress++;
  if (st.progress < batchTicks(factory, st, state)) return true;
  st.progress = 0;
  st.out++;
  st.outItem = st.product;
  events.push({ type: 'processed', station: line.id, item: st.product });
  return true;
}

export function lineStatus(
  st: LineState,
  binDefs: ReadonlyMap<string, BinDef>,
  bins: Readonly<Record<string, BinState>>,
): LineStatus {
  if (!st.built) return 'unbuilt';
  if (st.progress > 0) return 'processing';
  if (st.out >= LINE_OUTPUT || holdingOldProducts(st)) return 'blocked';
  return missingInput(st.product, binDefs, bins) ? 'starved' : 'idle';
}

/** Lines a factory needs built before one of them is kept for the big jobs (see endgameLine). */
const ENDGAME_LINE_FROM = 3;

/**
 * What the big jobs (data/endgame.ts) still want: the contract's products first, as it runs out of time,
 * then the statue's open stage. Each with its priority (0 contract, 1 statue).
 */
export function endgameNeeds(state: GameState): Map<ProductId, { n: number; rank: number }> {
  const out = new Map<ProductId, { n: number; rank: number }>();
  for (const product of Object.keys(state.contract.wants) as ProductId[]) {
    const n = contractNeeds(state, product);
    if (n > 0) out.set(product, { n, rank: 0 });
  }
  for (const product of Object.keys(RECIPES) as ProductId[]) {
    const n = monumentNeeds(state, product);
    if (n > 0 && !out.has(product)) out.set(product, { n, rank: 1 });
  }
  return out;
}

/**
 * The line kept for the big jobs: with the trucks always waiting, every line used to follow them and the
 * contract and the statue got nothing. Once a factory has ENDGAME_LINE_FROM lines built, its last built line
 * makes what the contract or the statue wants (whenever either wants something), and the staff take its
 * products there before any truck that isn't about to leave.
 */
export function endgameLine(factory: FactoryDef, state: GameState): LineDef | undefined {
  const built = factory.lines.filter((l) => state.lines[l.id]!.built);
  return built.length >= ENDGAME_LINE_FROM ? built.at(-1) : undefined;
}

/**
 * Auto lines follow the trucks (once there are employees to run them): an idle Auto line whose product no
 * waiting truck still needs switches to one that a truck does need and no other line is making, preferring
 * one whose metals are in the bins. With nothing for the trucks, they make what the contract and the statue
 * want; and one line (endgameLine) works for those first. Returns true if any line changed.
 */
export function autoAssignLines(factory: FactoryDef, binDefs: ReadonlyMap<string, BinDef>, state: GameState): boolean {
  if (state.employees.length === 0) return false;
  // What waiting and arriving trucks still need, less what's already sitting on output spots; rank 0 for
  // trucks and the contract, 1 for the statue, which can wait.
  const need = new Map<ProductId, { n: number; rank: number }>();
  const add = (p: ProductId, n: number, rank: number) => {
    const had = need.get(p);
    need.set(p, { n: (had?.n ?? 0) + n, rank: Math.min(rank, had?.rank ?? rank) });
  };
  for (const bay of Object.values(state.bays)) {
    if ((bay.phase === 'waiting' || bay.phase === 'arriving') && bay.item && isProduct(bay.item)) add(bay.item, bay.want - bay.have, 0);
  }
  const big = endgameNeeds(state);
  for (const [p, { n, rank }] of big) add(p, n, rank);
  for (const line of factory.lines) {
    const st = state.lines[line.id]!;
    if (!st.outItem) continue;
    for (const map of [need, big]) {
      const had = map.get(st.outItem);
      if (had) had.n -= st.out;
    }
  }
  const makeable = (p: ProductId) => !missingInput(p, binDefs, state.bins);
  const pickFrom = (wants: Map<ProductId, { n: number; rank: number }>, line: LineDef) => {
    const taken = new Set(factory.lines.filter((l) => l !== line && state.lines[l.id]!.built).map((l) => state.lines[l.id]!.product));
    return [...wants.entries()]
      .filter(([p, w]) => w.n > 0 && !taken.has(p) && productUnlocked(p, state))
      .sort((a, b) => Number(!makeable(a[0])) - Number(!makeable(b[0])) || a[1].rank - b[1].rank || b[1].n - a[1].n)[0]?.[0];
  };
  const reserved = endgameLine(factory, state);
  let changed = false;
  for (const line of factory.lines) {
    const st = state.lines[line.id]!;
    if (!st.built || !st.auto || st.progress > 0) continue;
    if (line === reserved && big.size > 0) {
      // The big jobs' line: keeps making one they want while it can, else moves to another one they want.
      if ((big.get(st.product)?.n ?? 0) > 0 && makeable(st.product)) continue;
      const pick = pickFrom(big, line);
      if (pick && (makeable(pick) || !big.has(st.product))) {
        if (pick !== st.product) {
          st.product = pick;
          changed = true;
        }
        continue;
      }
    }
    const cur = need.get(st.product);
    const needed = (cur?.n ?? 0) > 0;
    const starved = !makeable(st.product);
    let pick = pickFrom(need, line);
    if (needed) {
      // A truck's or the contract's order comes before the statue's.
      const better = !!pick && need.get(pick)!.rank < cur!.rank;
      if (!starved && !(better && makeable(pick!))) continue;
      // A line waiting on metal for an order keeps waiting, unless another order can be made right away.
      if (pick && !makeable(pick) && !better) pick = undefined;
    }
    if (pick && pick !== st.product) {
      st.product = pick;
      changed = true;
    }
  }
  return changed;
}

/**
 * Switches what a line makes, if that product is unlocked. A batch in progress is cancelled and its
 * metals go back to the bins. Returns true if the line changed.
 */
export function setLineProduct(
  factory: FactoryDef,
  lineId: string,
  product: ProductId,
  binDefs: ReadonlyMap<string, BinDef>,
  state: GameState,
): boolean {
  const st = state.lines[lineId];
  if (!st || !factory.lines.some((l) => l.id === lineId) || st.product === product || !productUnlocked(product, state)) return false;
  if (st.progress > 0) {
    for (const metal of recipeMetals(st.product)) {
      const bin = binFor(binDefs, metal);
      if (bin) state.bins[bin.id]!.count += RECIPES[st.product].inputs[metal]!;
    }
    st.progress = 0;
  }
  st.product = product;
  return true;
}

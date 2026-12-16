// Big contracts at the contract dock (data/endgame.ts CONTRACTS): one at a time, for a mix of products,
// with a long timer and double pay; every one filled adds a trophy, and some unlock exclusive looks.
import { businessLevel } from '../../data/balance';
import { CONTRACTS } from '../../data/endgame';
import { isProduct, PRODUCTS, type ItemId, type ProductId } from '../../data/items';
import { priceOf, productUnlocked } from '../effective';
import type { Place, SimEvent } from '../events';
import { secondsToTicks, type GameState } from '../state';
import { nextRandom } from './field';

/** How many more of `item` the active contract still wants (0 if none, or no contract). */
export function contractNeeds(state: GameState, item: ItemId): number {
  const c = state.contract;
  if (c.phase !== 'active' || !isProduct(item)) return 0;
  return Math.max(0, (c.wants[item] ?? 0) - (c.have[item] ?? 0));
}

/** What a contract pays when filled: its products at the stall's price, times CONTRACTS.payFactor. */
export function contractValue(state: GameState): number {
  let value = 0;
  for (const [item, n] of Object.entries(state.contract.wants)) value += priceOf(item as ProductId, state) * n;
  return Math.round(value * CONTRACTS.payFactor);
}

/**
 * A new contract's products: `CONTRACTS.products` different ones from the most valuable products the player
 * can make, each in a quantity worth about an equal share of `CONTRACTS.value` (at least two of each).
 */
export function newContract(state: GameState): Partial<Record<ProductId, number>> {
  const level = Math.min(businessLevel(state.earned), CONTRACTS.value.length - 1);
  const count = CONTRACTS.products[level] ?? 2;
  const budget = CONTRACTS.value[level] ?? 0;
  const pool = PRODUCTS.filter((p) => productUnlocked(p, state))
    .sort((a, b) => priceOf(b, state) - priceOf(a, state))
    .slice(0, count + 3);
  const wants: Partial<Record<ProductId, number>> = {};
  for (let i = 0; i < count && pool.length > 0; i++) {
    const product = pool.splice(Math.floor(nextRandom(state.field) * pool.length), 1)[0]!;
    wants[product] = Math.max(2, Math.round(budget / count / priceOf(product, state)));
  }
  return wants;
}

/**
 * The contract's cycle: closed until the dock opens, then a gap, then a contract that waits CONTRACTS.durationS.
 * If it runs out, what was loaded is paid at the stall's price (half of it counting towards XP, as with trucks).
 */
export function stepContract(state: GameState, events: SimEvent[]): boolean {
  const c = state.contract;
  if (businessLevel(state.earned) < CONTRACTS.requiresLevel) return false;
  switch (c.phase) {
    case 'closed':
      c.phase = 'gap';
      c.timer = secondsToTicks(CONTRACTS.firstGapS);
      return true;
    case 'gap':
      if (--c.timer > 0) return false;
      c.wants = newContract(state);
      c.have = {};
      if (Object.keys(c.wants).length === 0) {
        c.timer = secondsToTicks(CONTRACTS.gapS);
        return false;
      }
      c.phase = 'active';
      c.timer = secondsToTicks(CONTRACTS.durationS);
      events.push({ type: 'contractArrived', wants: { ...c.wants } });
      return true;
    case 'active': {
      if (--c.timer > 0) return false;
      let value = 0;
      for (const [item, n] of Object.entries(c.have)) value += priceOf(item as ProductId, state) * n;
      state.money += value;
      state.earned += Math.floor(value / 2);
      events.push({ type: 'contractExpired', value });
      c.phase = 'gap';
      c.timer = secondsToTicks(CONTRACTS.gapS);
      c.wants = {};
      c.have = {};
      return true;
    }
  }
}

/**
 * Loads one product the contract still wants from a stack (the top-most such item) onto the flatbed. Filling
 * the contract pays it out. Returns true if something was loaded.
 */
export function loadContract(state: GameState, stack: ItemId[], from: Place, dockId: string, events: SimEvent[], staff = false): boolean {
  const c = state.contract;
  if (c.phase !== 'active') return false;
  let index = stack.length - 1;
  while (index >= 0 && contractNeeds(state, stack[index]!) === 0) index--;
  if (index < 0) return false;
  const item = stack[index] as ProductId;
  stack.splice(index, 1);
  c.have[item] = (c.have[item] ?? 0) + 1;
  events.push({ type: 'itemMoved', item, from, to: dockId });
  if (Object.entries(c.wants).every(([p, n]) => (c.have[p as ProductId] ?? 0) >= n)) {
    // Double cash, but only the products' normal worth counts towards the next level, so contracts reward
    // without rushing the level curve (the trucks' rule for XP, in reverse).
    const value = contractValue(state);
    state.money += value;
    state.earned += Math.round(value / CONTRACTS.payFactor);
    state.contractsDone++;
    const reward = CONTRACTS.rewardsAt.indexOf(state.contractsDone);
    events.push({ type: 'contractDone', value, count: state.contractsDone, ...(reward >= 0 ? { reward } : {}), ...(staff ? { staff: true as const } : {}) });
    c.phase = 'gap';
    c.timer = secondsToTicks(CONTRACTS.gapS);
    c.wants = {};
    c.have = {};
  }
  return true;
}

// The statue (data/endgame.ts MONUMENT): built in stages on its plot. Each stage takes products, delivered on
// the plot's pad by the player or the staff, then cash paid on the same pad; each built stage raises product
// prices for good.
import { businessLevel } from '../../data/balance';
import { MONUMENT, type MonumentStage } from '../../data/endgame';
import { isProduct, type ItemId, type ProductId } from '../../data/items';
import type { Place, SimEvent } from '../events';
import type { GameState } from '../state';

/** The stage being built next, if any are left. */
export function nextStage(state: GameState): MonumentStage | undefined {
  return MONUMENT.stages[state.monument.stage];
}

/** Whether the next stage can be worked on: one is left and the business has reached its level. */
export function stageOpen(state: GameState): boolean {
  const stage = nextStage(state);
  return !!stage && businessLevel(state.earned) >= stage.level;
}

/** How many more of `item` the stage being built still needs (0 if none, or it isn't open yet). */
export function monumentNeeds(state: GameState, item: ItemId): number {
  if (!isProduct(item) || !stageOpen(state)) return 0;
  return Math.max(0, (nextStage(state)!.needs[item] ?? 0) - (state.monument.have[item] ?? 0));
}

/** Whether every product of the open stage is in, so only its cash is left. */
export function stageReady(state: GameState): boolean {
  const stage = nextStage(state);
  if (!stage || !stageOpen(state)) return false;
  return Object.entries(stage.needs).every(([p, n]) => (state.monument.have[p as ProductId] ?? 0) >= n);
}

/** Delivers one product the stage still needs from a stack (the top-most such item). Returns true if it did. */
export function deliverMonument(state: GameState, stack: ItemId[], from: Place, monumentId: string, events: SimEvent[]): boolean {
  let index = stack.length - 1;
  while (index >= 0 && monumentNeeds(state, stack[index]!) === 0) index--;
  if (index < 0) return false;
  const item = stack[index] as ProductId;
  stack.splice(index, 1);
  state.monument.have[item] = (state.monument.have[item] ?? 0) + 1;
  events.push({ type: 'itemMoved', item, from, to: monumentId });
  return true;
}

/** Pays `amount` towards the ready stage; builds it once fully paid. Returns true if the stage was built. */
export function payMonument(state: GameState, amount: number, events: SimEvent[]): boolean {
  const stage = nextStage(state);
  if (!stage) return false;
  state.monument.paid += amount;
  if (state.monument.paid < stage.cost) return false;
  state.monument.stage++;
  state.monument.have = {};
  state.monument.paid = 0;
  events.push({ type: 'monumentBuilt', stage: state.monument.stage });
  return true;
}

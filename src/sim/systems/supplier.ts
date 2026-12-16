import { SUPPLIER } from '../../data/balance';
import { metalUnlocked, supplyIntervalS, supplyLoad } from '../effective';
import { TRUCK_PLACE, type SimEvent } from '../events';
import { PIECE_KINDS, WRECK_KIND } from '../../data/scrap';
import { JACKPOT } from '../../data/endgame';
import { secondsToTicks, type GameState } from '../state';
import type { DumpDef } from '../stations';
import { nextRandom, randomKind, scatterPiece } from './field';

/** While the dump site is full, how often the depot checks whether to send the truck after all. */
const FULL_RECHECK_S = 3;

/**
 * The supplier truck: arrives on a timer, tips its load onto the dump site piece by piece (they scatter
 * across the field), then leaves. It isn't sent while the field is full, and if the field fills up while
 * it's tipping, it takes the rest of its load away again. Returns true if anything changed.
 */
export function stepSupplier(state: GameState, dump: DumpDef, events: SimEvent[]): boolean {
  const truck = state.truck;
  const field = state.field;
  switch (truck.phase) {
    case 'away':
      if (--truck.timer > 0) return false;
      if (field.pieces.length >= dump.capacity) {
        truck.timer = secondsToTicks(FULL_RECHECK_S);
        return false;
      }
      truck.phase = 'arriving';
      truck.timer = secondsToTicks(SUPPLIER.driveInS);
      truck.load = supplyLoad(state);
      events.push({ type: 'truckArriving' });
      return true;

    case 'arriving':
      if (--truck.timer > 0) return false;
      truck.phase = 'unloading';
      truck.timer = secondsToTicks(1 / SUPPLIER.unloadPerS);
      // Now and then, once gold is being found, the load brings a golden wreck (never two on the field).
      if (
        metalUnlocked(JACKPOT.requiresMetal, state) &&
        !field.pieces.some((p) => p.kind === WRECK_KIND) &&
        nextRandom(field) < JACKPOT.chance
      ) {
        const piece = scatterPiece(field, dump.zones.field, WRECK_KIND);
        events.push({ type: 'wreckArrived', x: piece.x, y: piece.y });
      }
      return true;

    case 'unloading':
      if (truck.load === 0 || field.pieces.length >= dump.capacity) {
        truck.phase = 'leaving';
        truck.timer = secondsToTicks(SUPPLIER.driveOutS);
        events.push({ type: 'truckLeaving' });
        return true;
      }
      if (--truck.timer > 0) return false;
      {
        const kind = randomKind(field, truck.load);
        scatterPiece(field, dump.zones.field, kind);
        truck.load = Math.max(0, truck.load - PIECE_KINDS[kind]!.units);
      }
      truck.timer = secondsToTicks(1 / SUPPLIER.unloadPerS);
      events.push({ type: 'itemMoved', item: SUPPLIER.item, from: TRUCK_PLACE, to: dump.id });
      return true;

    case 'waiting':
      // Old saves can have the truck waiting at a full yard, which it no longer does: it heads off.
      truck.phase = 'leaving';
      truck.timer = secondsToTicks(SUPPLIER.driveOutS);
      return true;

    case 'leaving':
      if (--truck.timer > 0) return false;
      truck.phase = 'away';
      truck.timer = secondsToTicks(supplyIntervalS(state));
      return true;
  }
}

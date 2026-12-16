import type { ItemId, MetalId, ProductId } from '../data/items';
import type { UpgradeId } from '../data/upgrades';

export type ProcessorStatus = 'idle' | 'processing' | 'ready' | 'blocked';

/** Where an item moved from or to: a station id, the player or the truck. */
export type Place = string;
export const PLAYER_PLACE = 'player';
export const TRUCK_PLACE = 'truck';

/** Things that happened during a tick, for the view, sound and UI to react to. */
export type SimEvent =
  | { type: 'itemMoved'; item: ItemId; from: Place; to: Place }
  | { type: 'processorStatus'; station: string; status: ProcessorStatus }
  | { type: 'storageFull'; station: string; item: ItemId }
  /** `staff` is set when an employee made the sale. */
  | { type: 'sold'; station: string; item: ItemId; value: number; staff?: true }
  | { type: 'processed'; station: string; item: ItemId }
  /** The shredder turned up a rarer metal than iron. */
  | { type: 'found'; station: string; item: ItemId }
  /** The player stood on the factory's recipe pad long enough to open the recipe card. */
  | { type: 'recipesOpen'; station: string }
  /** The player stood on the Scrap Dealer's storage pad long enough to open the sell card. */
  | { type: 'stockOpen'; station: string }
  | { type: 'upgraded'; upgrade: UpgradeId; level: number }
  | { type: 'needCash'; amount: number }
  | { type: 'built'; station: string }
  | { type: 'pickedUp'; kind: number; units: number; x: number; y: number }
  /** Scrap is within the magnet's reach but the player's hands are too full for it (every tick it lasts). */
  | { type: 'carryFull' }
  | { type: 'dropped'; count: number }
  | { type: 'orderArrived'; bay: string; item: ItemId; want: number }
  | { type: 'orderFilled'; bay: string; item: ItemId; value: number; staff?: true }
  | { type: 'orderExpired'; bay: string; have: number; want: number; value: number }
  | { type: 'hired'; count: number }
  | { type: 'locked'; level?: number; line?: string }
  /** A new business level, with the cash from its chest (already added to money). */
  | { type: 'levelUp'; level: number; chest: number }
  | { type: 'objectiveDone'; objective: string; reward: number }
  | { type: 'truckArriving' }
  | { type: 'truckWaiting' }
  | { type: 'truckLeaving' }
  /** A golden wreck was shredded: its burst of rare metal is on the tray. */
  | { type: 'jackpot'; station: string; metals: Partial<Record<MetalId, number>> }
  /** The supplier truck tipped a golden wreck onto the dump site. */
  | { type: 'wreckArrived'; x: number; y: number }
  | { type: 'contractArrived'; wants: Partial<Record<ProductId, number>> }
  /** `count` is contracts filled ever; `reward` the index of a look it unlocked (LOOK_REWARDS), if any. */
  | { type: 'contractDone'; value: number; count: number; reward?: number; staff?: true }
  | { type: 'contractExpired'; value: number }
  /** The statue's stage `stage` (1-based) is built. */
  | { type: 'monumentBuilt'; stage: number };

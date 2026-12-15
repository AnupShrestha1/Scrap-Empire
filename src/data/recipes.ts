// What the factory lines can make (docs/PROGRESSION.md §7.2). Each product sells at the stall for about
// 1.6× what its metals fetch raw; buyer trucks pay ORDERS.bonus on top.
import type { MetalId, ProductId } from './items';

export interface Recipe {
  /** Metals pulled from the bins for one batch. */
  inputs: Readonly<Partial<Record<MetalId, number>>>;
  batchS: number;
  /** Stall price per product. */
  price: number;
}

// Each common metal goes into four products (iron, aluminium, copper, titanium), gold into three and
// platinum into two, so no one metal is the bottleneck for most of the factory. Products from titanium
// up also take plenty of the common metals (2026-12-15): the shredder turns out about 30 iron per platinum, and with
// late recipes asking for only one or two common metals, iron and aluminium piled up in storage.
export const RECIPES: Readonly<Record<ProductId, Recipe>> = {
  sheet: { inputs: { iron: 3 }, batchS: 4, price: 40 },
  can: { inputs: { aluminium: 2 }, batchS: 3, price: 65 },
  toolbox: { inputs: { iron: 2, aluminium: 1 }, batchS: 4, price: 60 },
  wire: { inputs: { copper: 2 }, batchS: 4, price: 115 },
  motor: { inputs: { iron: 2, copper: 1 }, batchS: 5, price: 90 },
  radiator: { inputs: { aluminium: 2, copper: 1 }, batchS: 5, price: 125 },
  drillBit: { inputs: { iron: 5, titanium: 1 }, batchS: 6, price: 150 },
  bikeFrame: { inputs: { iron: 2, aluminium: 4, titanium: 1 }, batchS: 6, price: 215 },
  circuitBoard: { inputs: { aluminium: 2, copper: 3, gold: 1 }, batchS: 7, price: 370 },
  watch: { inputs: { iron: 4, titanium: 1, gold: 1 }, batchS: 7, price: 355 },
  catalyst: { inputs: { iron: 6, aluminium: 3, gold: 1, platinum: 1 }, batchS: 9, price: 660 },
  jetEngine: { inputs: { iron: 8, aluminium: 4, titanium: 3, platinum: 1 }, batchS: 10, price: 780 },
};

/** The metals a recipe needs, in input order. */
export function recipeMetals(product: ProductId): MetalId[] {
  return Object.keys(RECIPES[product].inputs) as MetalId[];
}

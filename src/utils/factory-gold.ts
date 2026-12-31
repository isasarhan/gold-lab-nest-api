import { Karat } from 'src/modules/order/schema/order.schema';

// Factory gold is stored as whole numbers, so adding thousands of entries never drifts:
// weights in milligrams, karats in thousandths (746.25 is 746250).
// `pureMg` is the real gold content in 995 (ramli) for every karat. This is not the receipts rule in
// gold.ts, which credits customers per 1000 below 995.

const PURE_FINENESS = 995_000;

export const toMg = (grams: number) => Math.round(grams * 1000);
export const toGrams = (mg: number) => mg / 1000;

export const toFineness = (karat: number) => Math.round(karat * 1000);
export const toKarat = (fineness: number) => fineness / 1000;

export const pureMg = (weightMg: number, fineness: number) => Math.round((weightMg * fineness) / PURE_FINENESS);

/** The average karat of a weight and the pure gold in it, in thousandths. 0 when there is no weight. */
export const averageFineness = (weightMg: number, pure: number) =>
  weightMg > 0 ? Math.round((pure * PURE_FINENESS) / weightMg) : 0;

export interface KaratRange {
  group: Karat;
  /** Used when gold arrives and no exact karat is typed. */
  defaultKarat: number;
  min: number;
  max: number;
}

export const DEFAULT_KARAT_RANGES: KaratRange[] = [
  { group: Karat.K18, defaultKarat: 750, min: 725, max: 780 },
  { group: Karat.K21, defaultKarat: 875, min: 850, max: 890 },
  { group: Karat.K24, defaultKarat: 995, min: 995, max: 999.9 },
];

/** Undefined for a karat outside every range (such as 910): the accountant chooses its group. */
export const karatGroupOf = (karat: number, ranges: KaratRange[] = DEFAULT_KARAT_RANGES) =>
  ranges.find(({ min, max }) => karat >= min && karat <= max)?.group;

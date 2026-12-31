import { Karat } from 'src/modules/order/schema/order.schema';

// `gold` is pure gold (ramli): weight converted to 995, the Lebanese standard. Balances are counted in it.
// Swiss pure gold is 999.9, so it converts to a little more than its weight.
// The web app has the same math in src/lib/gold.ts: change both together.

/** The Swiss ounce standard. */
const SWISS_KARAT = 999.9;

const INVOICE_KARATS: Record<Karat, number> = { [Karat.K18]: 750, [Karat.K21]: 875, [Karat.K24]: 995 };

export const invoiceGold = (weight = 0, karat: Karat = Karat.K18) => (weight * INVOICE_KARATS[karat]) / 995;

/** 999.9 is converted to 995 (31.1 g is 31.25 g); every karat below 995 counts per 1000. */
export const receiptGold = (weight = 0, karat = 995) => {
  if (karat === 995) return weight;
  return (weight * karat) / (karat === SWISS_KARAT ? 995 : 1000);
};

/** `receiptGold` for aggregations. */
export const RECEIPT_GOLD = {
  $switch: {
    branches: [
      { case: { $eq: [{ $ifNull: ['$karat', 995] }, 995] }, then: '$weight' },
      { case: { $eq: ['$karat', SWISS_KARAT] }, then: { $divide: [{ $multiply: ['$weight', '$karat'] }, 995] } },
    ],
    default: { $divide: [{ $multiply: ['$weight', '$karat'] }, 1000] },
  },
};
